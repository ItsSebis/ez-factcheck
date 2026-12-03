import { z } from "zod";
import { postJson, parseRetryAfter, type FetchLike } from "./http.js";
import {
  ProviderError,
  redactSecrets,
  type SearchOptions,
  type SearchProvider,
  type SearchResponse,
} from "./types.js";

/**
 * Tavily adapter (https://docs.tavily.com/documentation/api-reference/endpoint/search, read 2026-12-02).
 * The domain allow-list goes into `include_domains` (max 300, domains only: paths are not
 * documented), so restriction happens at query time. Path rules are enforced afterwards by
 * the allow-list filter in search.ts.
 */

export type TavilyConfig = {
  apiKey: string;
  fetch?: FetchLike;
  baseUrl?: string;
  /** basic = 1 credit, advanced = 2 credits. Default basic. */
  searchDepth?: "basic" | "advanced" | "fast" | "ultra-fast";
  /** Ask for full page text so the verbatim check can run without a separate fetch. Default true. */
  includeRawContent?: boolean;
  /**
   * Cap on raw page text kept per hit. Pages can be huge (one statistics page was 540 KB) and
   * Workers have 128 MB. The pipeline must use this same truncated text for the LLM and for the
   * verbatim check, so a quote can never be "verified" against text the model did not see.
   */
  maxContentChars?: number;
  timeoutMs?: number;
};

export const DEFAULT_MAX_CONTENT_CHARS = 120_000;

/** Tavily returns RFC-822 dates ("Sun, 31 Dec 2023 00:00:00 GMT"). Normalize to YYYY-MM-DD. */
export function normalizePublishedDate(raw: string): string | undefined {
  const t = Date.parse(raw);
  return Number.isNaN(t) ? undefined : new Date(t).toISOString().slice(0, 10);
}

const MAX_INCLUDE_DOMAINS = 300;
const MAX_RESULTS = 20;

const responseSchema = z.looseObject({
  results: z.array(
    z.looseObject({
      url: z.string(),
      title: z.string().nullish(),
      content: z.string().nullish(),
      raw_content: z.string().nullish(),
      published_date: z.string().nullish(),
    }),
  ),
  usage: z.looseObject({ credits: z.number().optional() }).nullish(),
});

export class TavilyProvider implements SearchProvider {
  readonly id = "tavily";
  private readonly fetchFn: FetchLike;

  constructor(private readonly cfg: TavilyConfig) {
    if (!cfg.apiKey.trim())
      throw new ProviderError("invalid_key", "tavily", "No search API key given");
    this.fetchFn = cfg.fetch ?? ((...a) => fetch(...a));
  }

  async search(query: string, opts: SearchOptions): Promise<SearchResponse> {
    if (opts.allowedDomains.length === 0 && !opts.discovery)
      throw new Error("TavilyProvider.search requires a non-empty allowedDomains list");
    const depth = this.cfg.searchDepth ?? "basic";
    const raw = (this.cfg.includeRawContent ?? true) && !opts.discovery;

    const body: Record<string, unknown> = {
      query,
      search_depth: depth,
      max_results: Math.min(Math.max(1, Math.floor(opts.max)), MAX_RESULTS),
      // Callers pass domains in priority order, so truncating keeps the most important ones.
      ...(opts.discovery
        ? {}
        : { include_domains: opts.allowedDomains.slice(0, MAX_INCLUDE_DOMAINS) }),
      include_published_date: true,
      include_usage: true,
      include_raw_content: raw ? "text" : false,
    };

    const res = await postJson({
      fetch: this.fetchFn,
      provider: this.id,
      url: `${(this.cfg.baseUrl ?? "https://api.tavily.com").replace(/\/+$/, "")}/search`,
      headers: { authorization: `Bearer ${this.cfg.apiKey}` },
      body,
      timeoutMs: this.cfg.timeoutMs ?? 30_000,
      secrets: [this.cfg.apiKey],
    });
    if (!res.ok)
      throw this.httpError(res.status, res.json, res.safeText, parseRetryAfter(res.headers));

    const parsed = responseSchema.safeParse(res.json);
    if (!parsed.success)
      throw new ProviderError("server", this.id, "Unexpected response format from Tavily", {
        status: res.status,
      });

    const cap = this.cfg.maxContentChars ?? DEFAULT_MAX_CONTENT_CHARS;
    const hits = parsed.data.results.map((r) => {
      const date = r.published_date ? normalizePublishedDate(r.published_date) : undefined;
      return {
        url: r.url,
        title: r.title ?? r.url,
        snippet: r.content ?? "",
        ...(date ? { publishedDate: date } : {}),
        ...(r.raw_content ? { content: r.raw_content.slice(0, cap) } : {}),
      };
    });
    return { hits, credits: parsed.data.usage?.credits ?? (depth === "advanced" ? 2 : 1) };
  }

  private httpError(
    status: number,
    json: unknown,
    safeText: string,
    retryAfter: number | undefined,
  ): ProviderError {
    const detail = z
      .looseObject({
        detail: z
          .union([
            z.string(),
            z.looseObject({ error: z.string().optional() }),
            z.array(z.unknown()),
          ])
          .optional(),
      })
      .safeParse(json);
    let message = safeText;
    if (detail.success) {
      const d = detail.data.detail;
      if (typeof d === "string") message = d;
      else if (d && !Array.isArray(d) && d.error) message = d.error;
    }
    message = redactSecrets(message, [this.cfg.apiKey]).slice(0, 300);
    const extra = {
      status,
      ...(retryAfter === undefined ? {} : { retryAfterSeconds: retryAfter }),
    };
    // Documented: 401 bad key, 429 rate limit, 432 plan/key limit, 433 pay-as-you-go limit.
    if (status === 401) return new ProviderError("invalid_key", this.id, message, extra);
    if (status === 429) return new ProviderError("rate_limited", this.id, message, extra);
    if (status === 432 || status === 433)
      return new ProviderError("quota_exhausted", this.id, message, extra);
    if (status === 400 || status === 422)
      return new ProviderError("bad_request", this.id, message, extra);
    return new ProviderError("server", this.id, message, extra);
  }
}
