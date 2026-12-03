import type { SourceInfo } from "../schema.js";
import { extractPage, problemFromStatus, type PageProblem } from "./extract-html.js";
import { safeFetch, SafeFetchError, type SafeFetchOptions } from "./safe-fetch.js";

export type UrlProblem =
  | PageProblem
  | "bad_url"
  | "http_error"
  | "network"
  | "timeout"
  | "too_large"
  | "unsupported_content_type"
  | "blocked_address";

export type UrlIngest =
  { ok: true; text: string; source: SourceInfo } | { ok: false; problem: UrlProblem };

/** Map a fetch failure to the reason shown to the user. Internals (addresses, redirects) stay hidden. */
export function problemFromFetchError(e: SafeFetchError): UrlProblem {
  switch (e.kind) {
    case "invalid_url":
    case "scheme":
    case "credentials":
    case "port":
    case "blocked_host":
    case "bad_redirect":
    case "too_many_redirects":
      return "bad_url";
    case "blocked_address":
      return "blocked_address";
    case "http_error":
      return (e.status !== undefined && problemFromStatus(e.status)) || "http_error";
    default:
      return e.kind;
  }
}

/** Fetch a page and reduce it to its main text and provenance. */
export async function ingestUrl(args: {
  url: string;
  fetch: SafeFetchOptions["fetch"];
  maxChars: number;
  fetchOptions?: Omit<SafeFetchOptions, "fetch">;
}): Promise<UrlIngest> {
  let page;
  try {
    page = await safeFetch(args.url, { fetch: args.fetch, ...args.fetchOptions });
  } catch (e) {
    if (e instanceof SafeFetchError) return { ok: false, problem: problemFromFetchError(e) };
    return { ok: false, problem: "network" };
  }
  // text/plain is already the text.
  if (page.contentType.startsWith("text/plain")) {
    const text = page.text.replace(/\r\n?/g, "\n").trim();
    if (text.length < 100) return { ok: false, problem: "too_short" };
    const cut = text.length > args.maxChars;
    return {
      ok: true,
      text: cut ? text.slice(0, args.maxChars).trimEnd() : text,
      source: { kind: "url", url: page.finalUrl, notes: cut ? ["truncated"] : [] },
    };
  }
  const ex = extractPage(page.text, page.finalUrl, { maxChars: args.maxChars });
  if (!ex.ok) return { ok: false, problem: ex.problem };
  return {
    ok: true,
    text: ex.text,
    source: {
      kind: "url",
      url: page.finalUrl,
      title: ex.title,
      publisher: ex.publisher,
      ...(ex.author ? { author: ex.author } : {}),
      ...(ex.date ? { date: ex.date } : {}),
      notes: [
        ...(ex.truncated || page.truncated ? (["truncated"] as const) : []),
        ...(ex.partial ? (["paywall_partial"] as const) : []),
      ],
    },
  };
}
