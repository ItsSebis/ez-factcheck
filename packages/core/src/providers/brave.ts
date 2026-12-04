import { z } from "zod";
import { postJson, parseRetryAfter, type FetchLike } from "./http.js";
import {
  ProviderError,
  redactSecrets,
  type SearchHit,
  type SearchOptions,
  type SearchProvider,
  type SearchResponse,
} from "./types.js";

/**
 * Brave Search API adapter, an alternative to Tavily (docs read 2026-12-04:
 * https://api-dashboard.search.brave.com/api-reference/web/search/get ,
 * .../documentation/resources/search-operators). Differences that matter here:
 *
 * - **No domain filter parameter.** The allow-list goes into the query as `site:a OR site:b ...`,
 *   and a query may have at most 600 characters and 75 words. So only the first domains of the
 *   (priority-ordered) allow-list fit, about 25. Hits are still sorted by the full policy
 *   afterwards (search.ts), so a hit from outside the list can never be cited. The cost is recall:
 *   a listed source that did not make the first domains is not searched for.
 * - **No page text.** Brave returns a description and up to five extra excerpts, never the page.
 *   The excerpt is all the model sees and all the verbatim check runs against, so fewer quotes
 *   will verify than with Tavily's relevance-ranked content.
 * - One request is one billable unit ($5 per 1,000 requests at the time of writing).
 *
 * Uses the documented POST form (same parameters as a JSON body) so the query is not in the URL.
 * Run against the real service on 2026-12-04 (evals/src/probe-brave.ts and a full check): the site: terms did
 * restrict results to listed domains (10 of 10 hits listed, none outside), POST with the token header works.
 * Observed: extra_snippets made no difference to excerpt length on that plan.
 */

export type BraveConfig = {
  apiKey: string;
  fetch?: FetchLike;
  baseUrl?: string;
  /** Ask for up to 5 extra excerpts per hit. Retried once without if the plan refuses them. */
  extraSnippets?: boolean;
  timeoutMs?: number;
};

const MAX_QUERY_CHARS = 600;
const MAX_QUERY_WORDS = 75;
const MAX_RESULTS = 20;
const MAX_EXCERPT_CHARS = 4_000;

const COUNTRY: Record<string, string> = { de: "DE", us: "US", uk: "GB", eu: "ALL", int: "ALL" };

const wordCount = (s: string): number => s.split(/\s+/).filter(Boolean).length;

/**
 * "<query> site:a.de OR site:b.de ...", as many domains as fit Brave's query limits. Operators the
 * caller's query may carry (`site:`) are removed so the restriction cannot be changed from inside it.
 */
export function buildBraveQuery(query: string, domains: readonly string[]): string {
  const base = query
    .replace(/\bsite:\S*/gi, " ")
    .replace(/\s+/g, " ")
    .trim();
  let out = base;
  let words = wordCount(base);
  let used = 0;
  for (const d of domains) {
    if (!/^[a-z0-9.-]+$/i.test(d)) continue;
    const term = used === 0 ? `site:${d}` : `OR site:${d}`;
    const next = out ? `${out} ${term}` : term;
    const nextWords = words + (used === 0 ? 1 : 2);
    if (next.length > MAX_QUERY_CHARS || nextWords > MAX_QUERY_WORDS) break;
    out = next;
    words = nextWords;
    used += 1;
  }
  return out.slice(0, MAX_QUERY_CHARS);
}

const TAGS = /<[^>]*>/g;
const ENTITIES: Record<string, string> = {
  "&amp;": "&",
  "&lt;": "<",
  "&gt;": ">",
  "&quot;": '"',
  "&#x27;": "'",
  "&#39;": "'",
  "&nbsp;": " ",
};
/** Brave can put highlight tags and HTML entities into snippets; the verbatim check wants plain text. */
export function plainText(s: string): string {
  return s
    .replace(TAGS, "")
    .replace(/&(?:amp|lt|gt|quot|nbsp|#x27|#39);/g, (m) => ENTITIES[m] ?? m)
    .replace(/\s+/g, " ")
    .trim();
}

const responseSchema = z.looseObject({
  web: z
    .looseObject({
      results: z
        .array(
          z.looseObject({
            url: z.string(),
            title: z.string().nullish(),
            description: z.string().nullish(),
            extra_snippets: z.array(z.string()).nullish(),
            page_age: z.string().nullish(),
          }),
        )
        .nullish(),
    })
    .nullish(),
});

const errorSchema = z.looseObject({
  error: z.looseObject({ code: z.string().optional(), detail: z.string().nullish() }).optional(),
});

export class BraveProvider implements SearchProvider {
  readonly id = "brave";
  private readonly fetchFn: FetchLike;

  constructor(private readonly cfg: BraveConfig) {
    if (!cfg.apiKey.trim())
      throw new ProviderError("invalid_key", "brave", "No search API key given");
    this.fetchFn = cfg.fetch ?? ((...a) => fetch(...a));
  }

  async search(query: string, opts: SearchOptions): Promise<SearchResponse> {
    if (opts.allowedDomains.length === 0 && !opts.discovery)
      throw new Error("BraveProvider.search requires a non-empty allowedDomains list");
    const q = opts.discovery
      ? query
          .replace(/\bsite:\S*/gi, " ")
          .replace(/\s+/g, " ")
          .trim()
          .slice(0, MAX_QUERY_CHARS)
      : buildBraveQuery(query, opts.allowedDomains);
    const base: Record<string, unknown> = {
      q,
      count: Math.min(Math.max(1, Math.floor(opts.max)), MAX_RESULTS),
      text_decorations: false,
      spellcheck: false,
      result_filter: "web",
      ...(opts.region ? { country: COUNTRY[opts.region] ?? "ALL" } : {}),
    };
    const wantExtra = (this.cfg.extraSnippets ?? true) && !opts.discovery;

    let res = await this.post(wantExtra ? { ...base, extra_snippets: true } : base);
    if (!res.ok && wantExtra && this.errorCode(res.json) === "OPTION_NOT_IN_PLAN")
      res = await this.post(base);
    if (!res.ok)
      throw this.httpError(res.status, res.json, res.safeText, parseRetryAfter(res.headers));

    const parsed = responseSchema.safeParse(res.json);
    if (!parsed.success)
      throw new ProviderError("server", this.id, "Unexpected response format from Brave", {
        status: res.status,
      });
    const hits: SearchHit[] = (parsed.data.web?.results ?? []).map((r) => {
      const parts = [r.description ?? "", ...(r.extra_snippets ?? [])]
        .map(plainText)
        .filter((p) => p.length > 0);
      const t = r.page_age ? Date.parse(r.page_age) : NaN;
      return {
        url: r.url,
        title: plainText(r.title ?? "") || r.url,
        snippet: parts.join(" … ").slice(0, MAX_EXCERPT_CHARS),
        ...(Number.isNaN(t) ? {} : { publishedDate: new Date(t).toISOString().slice(0, 10) }),
      };
    });
    return { hits, credits: 1 };
  }

  private post(body: Record<string, unknown>) {
    return postJson({
      fetch: this.fetchFn,
      provider: this.id,
      url: `${(this.cfg.baseUrl ?? "https://api.search.brave.com").replace(/\/+$/, "")}/res/v1/web/search`,
      headers: { "x-subscription-token": this.cfg.apiKey, accept: "application/json" },
      body,
      timeoutMs: this.cfg.timeoutMs ?? 30_000,
      secrets: [this.cfg.apiKey],
    });
  }

  private errorCode(json: unknown): string | undefined {
    const p = errorSchema.safeParse(json);
    return p.success ? p.data.error?.code : undefined;
  }

  private httpError(
    status: number,
    json: unknown,
    safeText: string,
    retryAfter: number | undefined,
  ): ProviderError {
    const p = errorSchema.safeParse(json);
    const code = p.success ? p.data.error?.code : undefined;
    const detail = p.success ? p.data.error?.detail : undefined;
    const message = redactSecrets(detail || safeText, [this.cfg.apiKey]).slice(0, 300);
    const extra = {
      status,
      ...(retryAfter === undefined ? {} : { retryAfterSeconds: retryAfter }),
    };
    // Documented codes: SUBSCRIPTION_TOKEN_INVALID (422), SUBSCRIPTION_NOT_FOUND (404),
    // RATE_LIMITED and QUOTA_LIMITED (both 429). The rest of the list has no documented status.
    if (code === "SUBSCRIPTION_TOKEN_INVALID" || code === "SUBSCRIPTION_NOT_FOUND")
      return new ProviderError("invalid_key", this.id, message, extra);
    if (code === "RATE_LIMITED") return new ProviderError("rate_limited", this.id, message, extra);
    if (code === "QUOTA_LIMITED" || code === "CREDIT_EXHAUSTED" || code === "USAGE_LIMIT_EXCEEDED")
      return new ProviderError("quota_exhausted", this.id, message, extra);
    if (status === 401 || status === 403)
      return new ProviderError("invalid_key", this.id, message, extra);
    if (status === 429) return new ProviderError("rate_limited", this.id, message, extra);
    if (status === 400 || status === 422)
      return new ProviderError("bad_request", this.id, message, extra);
    return new ProviderError("server", this.id, message, extra);
  }
}
