import { ProviderError, RequestLimitError, redactSecrets } from "./types.js";

export type FetchLike = typeof fetch;

export type HttpResult = {
  status: number;
  ok: boolean;
  headers: Headers;
  /** Parsed JSON body, or undefined if the body was not JSON. */
  json: unknown;
  /** Raw body text, already truncated and redacted. Safe for error messages. */
  safeText: string;
};

const MAX_ERROR_TEXT = 300;

function isTimeout(e: unknown): boolean {
  return e instanceof Error && (e.name === "TimeoutError" || e.name === "AbortError");
}

export function parseRetryAfter(headers: Headers, nowMs: number = Date.now()): number | undefined {
  const v = headers.get("retry-after");
  if (!v) return undefined;
  const secs = Number(v);
  if (Number.isFinite(secs) && secs >= 0) return Math.ceil(secs);
  const at = Date.parse(v);
  return Number.isNaN(at) ? undefined : Math.max(0, Math.ceil((at - nowMs) / 1000));
}

/**
 * POST JSON and normalize transport failures into ProviderError. Non-2xx responses are
 * returned (not thrown) so each adapter can map its vendor's status codes.
 */
export async function postJson(args: {
  fetch: FetchLike;
  provider: string;
  url: string;
  headers: Record<string, string>;
  body: unknown;
  timeoutMs: number;
  secrets: readonly string[];
}): Promise<HttpResult> {
  return requestJson({
    ...args,
    method: "POST",
    headers: { "content-type": "application/json", ...args.headers },
    body: JSON.stringify(args.body),
  });
}

/** GET and parse JSON, with the same error handling as `postJson`. */
export async function getJson(args: {
  fetch: FetchLike;
  provider: string;
  url: string;
  headers: Record<string, string>;
  timeoutMs: number;
  secrets: readonly string[];
}): Promise<HttpResult> {
  return requestJson({ ...args, method: "GET" });
}

async function requestJson(args: {
  fetch: FetchLike;
  provider: string;
  url: string;
  method: "GET" | "POST";
  headers: Record<string, string>;
  body?: string;
  timeoutMs: number;
  secrets: readonly string[];
}): Promise<HttpResult> {
  let res: Response;
  try {
    res = await args.fetch(args.url, {
      method: args.method,
      headers: args.headers,
      ...(args.body === undefined ? {} : { body: args.body }),
      signal: AbortSignal.timeout(args.timeoutMs),
    });
  } catch (e) {
    if (e instanceof RequestLimitError)
      throw new ProviderError("request_limit", args.provider, e.message, { cause: e });
    const timedOut = isTimeout(e);
    throw new ProviderError(
      timedOut ? "timeout" : "network",
      args.provider,
      timedOut
        ? `Request timed out after ${args.timeoutMs} ms`
        : `Network error while contacting the provider (${causeText(e)})`,
      { cause: e },
    );
  }

  let text: string;
  try {
    text = await res.text();
  } catch (e) {
    // The request timeout also covers reading the body, so a slow model can time out here.
    if (isTimeout(e))
      throw new ProviderError(
        "timeout",
        args.provider,
        `Request timed out after ${args.timeoutMs} ms`,
        {
          status: res.status,
          cause: e,
        },
      );
    throw new ProviderError(
      "network",
      args.provider,
      "Connection lost while reading the response",
      {
        status: res.status,
        cause: e,
      },
    );
  }
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    json = undefined;
  }
  return {
    status: res.status,
    ok: res.ok,
    headers: res.headers,
    json,
    safeText: redactSecrets(text.slice(0, MAX_ERROR_TEXT), args.secrets),
  };
}

/** The runtime's own reason ("fetch failed", "Too many subrequests"), short; fetch errors carry no keys. */
function causeText(e: unknown): string {
  const inner = e instanceof Error && e.cause instanceof Error ? e.cause : undefined;
  const parts = [e, inner].flatMap((x) => (x instanceof Error ? [`${x.name}: ${x.message}`] : []));
  return (parts.join(" / ") || "unknown").slice(0, 160);
}
