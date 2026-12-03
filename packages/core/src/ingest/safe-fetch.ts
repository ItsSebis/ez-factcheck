import { validateUrl, type UrlRejection } from "./ssrf.js";

export type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

export type SafeFetchErrorKind =
  | UrlRejection
  | "too_many_redirects"
  | "bad_redirect"
  | "timeout"
  | "network"
  | "http_error"
  | "too_large"
  | "unsupported_content_type";

/** A fetch that was refused or failed. `status` is set for `http_error`. Messages never contain page content. */
export class SafeFetchError extends Error {
  override readonly name = "SafeFetchError";
  constructor(
    readonly kind: SafeFetchErrorKind,
    message: string,
    readonly status?: number,
  ) {
    super(message);
  }
}

export type SafeFetchOptions = {
  /**
   * The network. Use a connector that checks resolved addresses at connect time (Node:
   * safe-fetch-node.ts), otherwise a hostname that resolves to a private address gets through.
   */
  fetch: FetchLike;
  timeoutMs?: number;
  maxBytes?: number;
  maxRedirects?: number;
  /** Lower-case content types accepted, matched by prefix. */
  accept?: readonly string[];
  userAgent?: string;
  allowedPorts?: readonly number[];
};

export type SafeFetchResult = {
  /** URL after redirects. */
  finalUrl: string;
  status: number;
  contentType: string;
  /** Decoded body text, cut at maxBytes. */
  text: string;
  truncated: boolean;
};

export const DEFAULT_ACCEPT = ["text/html", "application/xhtml+xml", "text/plain"] as const;
const DEFAULT_UA = "Mozilla/5.0 (compatible; EZ-Factcheck/0.1; +https://github.com/)";

/**
 * SSRF-safe GET (PLAN.md section 2): http(s) only, public addresses only, every redirect target
 * re-validated, bounded time, bounded size, content type allow-list. Returns decoded text.
 */
export async function safeFetch(rawUrl: string, opts: SafeFetchOptions): Promise<SafeFetchResult> {
  const timeoutMs = opts.timeoutMs ?? 10_000;
  const maxBytes = opts.maxBytes ?? 2_000_000;
  const maxRedirects = opts.maxRedirects ?? 5;
  const accept = opts.accept ?? DEFAULT_ACCEPT;
  const deadline = Date.now() + timeoutMs;
  const portOpt = opts.allowedPorts ? { allowedPorts: opts.allowedPorts } : {};

  let current = rawUrl;
  for (let hop = 0; hop <= maxRedirects; hop++) {
    const check = validateUrl(current, portOpt);
    if (!check.ok)
      throw new SafeFetchError(
        hop === 0 ? check.reason : "bad_redirect",
        hop === 0
          ? `This address cannot be fetched (${check.reason}).`
          : `A redirect led to an address that cannot be fetched (${check.reason}).`,
      );

    const remaining = deadline - Date.now();
    if (remaining <= 0) throw new SafeFetchError("timeout", "The page took too long to answer.");
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), remaining);
    try {
      let res: Response;
      try {
        res = await opts.fetch(check.url.href, {
          method: "GET",
          redirect: "manual",
          signal: ctl.signal,
          headers: {
            accept: accept.join(", "),
            "accept-language": "de,en;q=0.8",
            "user-agent": opts.userAgent ?? DEFAULT_UA,
          },
        });
      } catch (e) {
        throw classify(e, ctl.signal.aborted);
      }

      if (res.status >= 300 && res.status < 400) {
        const location = res.headers.get("location");
        await res.body?.cancel().catch(() => undefined);
        if (!location) throw new SafeFetchError("bad_redirect", "A redirect had no target.");
        try {
          current = new URL(location, check.url).href;
        } catch {
          throw new SafeFetchError("bad_redirect", "A redirect had an invalid target.");
        }
        continue;
      }
      if (!res.ok) {
        await res.body?.cancel().catch(() => undefined);
        throw new SafeFetchError(
          "http_error",
          `The page answered with HTTP ${res.status}.`,
          res.status,
        );
      }

      const contentType = (res.headers.get("content-type") ?? "").toLowerCase();
      const mime = contentType.split(";")[0]?.trim() ?? "";
      if (!accept.some((a) => mime.startsWith(a))) {
        await res.body?.cancel().catch(() => undefined);
        throw new SafeFetchError(
          "unsupported_content_type",
          `The page is not a web page or text (${mime || "unknown type"}).`,
        );
      }
      const declared = Number(res.headers.get("content-length"));
      if (Number.isFinite(declared) && declared > maxBytes * 5) {
        await res.body?.cancel().catch(() => undefined);
        throw new SafeFetchError("too_large", "The page is too large.");
      }

      let body: { bytes: Uint8Array; truncated: boolean };
      try {
        body = await readCapped(res, maxBytes);
      } catch (e) {
        throw classify(e, ctl.signal.aborted);
      }
      return {
        finalUrl: check.url.href,
        status: res.status,
        contentType: mime,
        text: decode(body.bytes, contentType),
        truncated: body.truncated,
      };
    } finally {
      clearTimeout(timer);
    }
  }
  throw new SafeFetchError("too_many_redirects", "The address redirected too many times.");
}

function classify(e: unknown, timedOut: boolean): SafeFetchError {
  if (e instanceof SafeFetchError) return e;
  if (timedOut) return new SafeFetchError("timeout", "The page took too long to answer.");
  // The Node connector refuses private addresses at connect time with this marker.
  const msg =
    e instanceof Error ? `${e.message} ${String((e as { cause?: unknown }).cause ?? "")}` : "";
  if (msg.includes("EZ_BLOCKED_ADDRESS"))
    return new SafeFetchError(
      "blocked_address",
      "This address cannot be fetched (blocked_address).",
    );
  return new SafeFetchError("network", "Could not reach the page.");
}

async function readCapped(
  res: Response,
  maxBytes: number,
): Promise<{ bytes: Uint8Array; truncated: boolean }> {
  if (!res.body) return { bytes: new Uint8Array(), truncated: false };
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  let truncated = false;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    if (total + value.length > maxBytes) {
      chunks.push(value.slice(0, maxBytes - total));
      total = maxBytes;
      truncated = true;
      await reader.cancel().catch(() => undefined);
      break;
    }
    chunks.push(value);
    total += value.length;
  }
  const bytes = new Uint8Array(total);
  let off = 0;
  for (const c of chunks) {
    bytes.set(c, off);
    off += c.length;
  }
  return { bytes, truncated };
}

/** Decode with the charset from the header or an early <meta>; UTF-8 otherwise. */
function decode(bytes: Uint8Array, contentType: string): string {
  const fromHeader = /charset\s*=\s*["']?([\w-]+)/i.exec(contentType)?.[1];
  const head = new TextDecoder("latin1").decode(bytes.slice(0, 2048));
  const fromMeta = /<meta[^>]+charset\s*=\s*["']?([\w-]+)/i.exec(head)?.[1];
  const label = (fromHeader ?? fromMeta ?? "utf-8").toLowerCase();
  try {
    return new TextDecoder(label).decode(bytes);
  } catch {
    return new TextDecoder("utf-8").decode(bytes);
  }
}
