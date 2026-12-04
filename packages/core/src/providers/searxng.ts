import { z } from "zod";
import { validateUrl } from "../ingest/ssrf.js";
import { getJson, parseRetryAfter, type FetchLike } from "./http.js";
import {
  ProviderError,
  redactSecrets,
  type SearchHit,
  type SearchOptions,
  type SearchProvider,
  type SearchResponse,
} from "./types.js";

/**
 * SearXNG adapter: a self-hosted metasearch instance, via its JSON API
 * (GET <instance>/search?q=...&format=json; the instance must list `json` under `search.formats`
 * in its settings.yml, https://docs.searxng.org/dev/search_api.html, from the project's documentation,
 * not yet run against a real instance). What differs from Tavily and Brave:
 *
 * - **Free, but no promises.** The instance asks Google, Bing and others on the user's behalf; those
 *   rate-limit or CAPTCHA it at any time. The answer names the engines that failed
 *   (`unresponsive_engines`). No results plus failed engines is raised as an error (it must not read
 *   as "no source exists"); results plus failed engines are returned with `degraded` set so the run
 *   can say the list may be incomplete.
 * - **No ranking of our own.** Results are whatever the configured engines return, merged. The
 *   pipeline's own tier ordering and verbatim check do the sorting that matters.
 * - **No domain filter.** The allow-list goes into the query as `(site:a OR site:b ...)` for the
 *   first few domains; engines differ in how well they honour it. Hits are sorted by the full
 *   policy afterwards, so a hit outside the list is never cited.
 * - **Snippets only**, like Brave: the quote check runs on the excerpt.
 * - **The address is the user's.** It comes with the request, so the server would fetch a URL chosen
 *   by a stranger. The API layer passes a fetch with the connect-time address check (public
 *   addresses only) unless the operator explicitly allows private ones for a server that only
 *   they can reach. This class validates the shape of the address in both modes.
 */

export type SearxngConfig = {
  /** The instance, e.g. https://search.example.org (a path prefix is allowed). */
  baseUrl: string;
  /** Optional: sent as a Bearer token, for an instance behind a proxy that asks for one. */
  apiKey?: string | undefined;
  /** Allow addresses on private networks (localhost, 192.168.x.x). Only for a server only the operator reaches. */
  allowPrivate?: boolean | undefined;
  fetch?: FetchLike;
  timeoutMs?: number;
};

const MAX_QUERY_CHARS = 300;
const MAX_SITE_TERMS = 8;
const MAX_RESULTS = 20;
const MAX_EXCERPT_CHARS = 4_000;
const PUBLIC_PORTS = [80, 443, 8080, 8443, 8888] as const;

/** The instance address, or why it is not acceptable. Never fetches anything. */
export function parseInstanceUrl(
  raw: string,
  allowPrivate: boolean,
): { ok: true; base: string } | { ok: false; message: string } {
  const bad = (message: string) => ({ ok: false as const, message });
  const text = raw.trim();
  if (!text || text.length > 300) return bad("The SearXNG address is missing or too long.");
  let url: URL;
  if (allowPrivate) {
    try {
      url = new URL(text);
    } catch {
      return bad("The SearXNG address is not a valid URL.");
    }
    if (url.protocol !== "http:" && url.protocol !== "https:")
      return bad("The SearXNG address must start with http:// or https://.");
    if (url.username || url.password)
      return bad("Leave the user name and password out of the SearXNG address.");
    if (!url.hostname) return bad("The SearXNG address has no host name.");
  } else {
    const v = validateUrl(text, { allowedPorts: PUBLIC_PORTS });
    // A private address on an odd port should be called private, not "port not allowed".
    const reason =
      !v.ok && v.reason === "port"
        ? (() => {
            const again = validateUrl(text, { allowedPorts: [Number(new URL(text).port)] });
            return again.ok ? "port" : again.reason;
          })()
        : !v.ok
          ? v.reason
          : undefined;
    if (!v.ok)
      return bad(
        reason === "blocked_address" || reason === "blocked_host"
          ? "This server only reaches public SearXNG addresses. An instance on a private network or localhost needs a server that is set up for it (SEARXNG_ALLOW_PRIVATE)."
          : reason === "credentials"
            ? "Leave the user name and password out of the SearXNG address."
            : reason === "port"
              ? "That port is not allowed for a SearXNG address on this server."
              : "The SearXNG address is not a valid http(s) URL.",
      );
    url = v.url;
    if (url.protocol !== "https:")
      return bad("Use an https:// address for a SearXNG instance on the internet.");
  }
  if (url.search || url.hash) return bad("Give the SearXNG address without ? or # parts.");
  const base = `${url.protocol}//${url.host}${url.pathname}`.replace(/\/+$/, "");
  return { ok: true, base };
}

/** "<query> (site:a OR site:b ...)" for the first domains of the priority-ordered allow-list. */
export function buildSearxngQuery(query: string, domains: readonly string[]): string {
  const base = query
    .replace(/\bsite:\S*/gi, " ")
    .replace(/\s+/g, " ")
    .trim();
  const sites = domains
    .filter((d) => /^[a-z0-9.-]+$/i.test(d))
    .slice(0, MAX_SITE_TERMS)
    .map((d) => `site:${d}`);
  const all = sites.length ? `${base} (${sites.join(" OR ")})` : base;
  if (all.length <= MAX_QUERY_CHARS) return all;
  // Too long: fewer domains rather than a cut-off query.
  for (let n = sites.length - 1; n >= 1; n--) {
    const q = `${base} (${sites.slice(0, n).join(" OR ")})`;
    if (q.length <= MAX_QUERY_CHARS) return q;
  }
  return base.slice(0, MAX_QUERY_CHARS);
}

const plain = (s: string): string =>
  s
    .replace(/<[^>]*>/g, "")
    .replace(/\s+/g, " ")
    .trim();

const responseSchema = z.looseObject({
  results: z
    .array(
      z.looseObject({
        url: z.string(),
        title: z.string().nullish(),
        content: z.string().nullish(),
        publishedDate: z.string().nullish(),
      }),
    )
    .nullish(),
  unresponsive_engines: z.array(z.unknown()).nullish(),
});

/** ["google", "CAPTCHA"] or "google" -> "google (CAPTCHA)" / "google". Bounded and plain text. */
function engineNames(raw: readonly unknown[] | null | undefined): string[] {
  const out: string[] = [];
  for (const e of raw ?? []) {
    const [name, why] = Array.isArray(e) ? e : [e, undefined];
    if (typeof name !== "string" || !name) continue;
    const reason = typeof why === "string" && why ? ` (${plain(why).slice(0, 40)})` : "";
    out.push(`${plain(name).slice(0, 40)}${reason}`);
    if (out.length >= 10) break;
  }
  return out;
}

export class SearxngProvider implements SearchProvider {
  readonly id = "searxng";
  private readonly fetchFn: FetchLike;
  private readonly base: string;

  constructor(private readonly cfg: SearxngConfig) {
    const parsed = parseInstanceUrl(cfg.baseUrl, cfg.allowPrivate ?? false);
    if (!parsed.ok) throw new ProviderError("bad_request", "searxng", parsed.message);
    this.base = parsed.base;
    this.fetchFn = cfg.fetch ?? ((...a) => fetch(...a));
  }

  async search(query: string, opts: SearchOptions): Promise<SearchResponse> {
    if (opts.allowedDomains.length === 0 && !opts.discovery)
      throw new Error("SearxngProvider.search requires a non-empty allowedDomains list");
    const q = opts.discovery
      ? query
          .replace(/\bsite:\S*/gi, " ")
          .replace(/\s+/g, " ")
          .trim()
          .slice(0, MAX_QUERY_CHARS)
      : buildSearxngQuery(query, opts.allowedDomains);
    const params = new URLSearchParams({
      q,
      format: "json",
      categories: "general",
      language: "auto",
      safesearch: "0",
      pageno: "1",
    });
    const secrets = [this.cfg.apiKey, this.cfg.baseUrl].filter((x): x is string => !!x);
    const res = await getJson({
      fetch: this.fetchFn,
      provider: this.id,
      url: `${this.base}/search?${params.toString()}`,
      headers: {
        accept: "application/json",
        ...(this.cfg.apiKey ? { authorization: `Bearer ${this.cfg.apiKey}` } : {}),
      },
      timeoutMs: this.cfg.timeoutMs ?? 25_000,
      secrets,
    });
    if (!res.ok) throw this.httpError(res.status, res.safeText, parseRetryAfter(res.headers));

    const parsed = responseSchema.safeParse(res.json);
    if (!parsed.success)
      throw new ProviderError(
        "server",
        this.id,
        "The instance did not answer with JSON search results. Check the address and that json is enabled in its settings.yml.",
        { status: res.status },
      );

    const max = Math.min(Math.max(1, Math.floor(opts.max)), MAX_RESULTS);
    const hits: SearchHit[] = [];
    const seen = new Set<string>();
    for (const r of parsed.data.results ?? []) {
      if (!/^https?:\/\//i.test(r.url) || seen.has(r.url)) continue;
      seen.add(r.url);
      const t = r.publishedDate ? Date.parse(r.publishedDate) : NaN;
      hits.push({
        url: r.url,
        title: plain(r.title ?? "") || r.url,
        snippet: plain(r.content ?? "").slice(0, MAX_EXCERPT_CHARS),
        ...(Number.isNaN(t) ? {} : { publishedDate: new Date(t).toISOString().slice(0, 10) }),
      });
      if (hits.length >= max) break;
    }
    const degraded = engineNames(parsed.data.unresponsive_engines);
    if (hits.length === 0 && degraded.length > 0)
      throw new ProviderError(
        "rate_limited",
        this.id,
        redactSecrets(
          `The instance found nothing because its search engines did not answer: ${degraded.join(", ")}. They may be rate-limiting or blocking it.`,
          secrets,
        ),
      );
    return { hits, credits: 0, ...(degraded.length ? { degraded } : {}) };
  }

  private httpError(status: number, safeText: string, retryAfter: number | undefined) {
    const secrets = [this.cfg.apiKey, this.cfg.baseUrl].filter((x): x is string => !!x);
    const message = redactSecrets(plain(safeText), secrets).slice(0, 200);
    const extra = {
      status,
      ...(retryAfter === undefined ? {} : { retryAfterSeconds: retryAfter }),
    };
    if (status === 401)
      return new ProviderError(
        "invalid_key",
        this.id,
        "The instance asked for a key and did not accept the one given.",
        extra,
      );
    if (status === 403)
      return new ProviderError(
        "bad_request",
        this.id,
        "The instance refused the request (403). Usually json is not enabled: add json to search.formats in its settings.yml. A bot limiter or a proxy can also cause this.",
        extra,
      );
    if (status === 429)
      return new ProviderError(
        "rate_limited",
        this.id,
        "The instance is rate-limiting this request.",
        extra,
      );
    if (status === 404)
      return new ProviderError(
        "bad_request",
        this.id,
        "The address does not look like a SearXNG instance (404). Check the address and its path.",
        extra,
      );
    if (status >= 400 && status < 500)
      return new ProviderError("bad_request", this.id, message || `HTTP ${status}`, extra);
    return new ProviderError(
      "server",
      this.id,
      message || `The instance failed (${status}).`,
      extra,
    );
  }
}
