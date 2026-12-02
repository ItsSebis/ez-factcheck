/**
 * Verbatim check: a passage an LLM claims to quote must really occur in the page text
 * we fetched (or the search tool returned). Evidence that fails is discarded.
 * Pure and dependency-free so it can run anywhere.
 */

export const MIN_FRAGMENT_CHARS = 20;

const QUOTES = /[\u2018\u2019\u201A\u201B\u2032`\u00B4]/g; // single quotes, prime, backtick, acute
const DQUOTES = /[\u201C\u201D\u201E\u201F\u2033\u00AB\u00BB]/g; // double quotes, guillemets
const DASHES = /[\u2010-\u2015\u2212]/g; // hyphens, en/em dash, minus
const INVISIBLE = /[\u00AD\u200B-\u200D\u2060\uFEFF]/g; // soft hyphen, zero-width chars

/** Normalize text for comparison: Unicode NFKC, quotes/dashes unified, case and whitespace folded. */
export function normalizeForMatch(text: string): string {
  return text
    .normalize("NFKC")
    .replace(INVISIBLE, "")
    .replace(QUOTES, "'")
    .replace(DQUOTES, '"')
    .replace(DASHES, "-")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}

/** Page text normalized once, so several passages can be checked without redoing the work. */
export type PreparedPage = { readonly normalized: string };

export function preparePage(pageText: string): PreparedPage {
  return { normalized: normalizeForMatch(pageText) };
}

export type VerbatimResult =
  { ok: true; fragments: number } | { ok: false; reason: "empty" | "too_short" | "not_found" };

// An LLM may quote with an elision. Split on "..." / "…" / "[...]" and require every
// fragment to appear in order. Each fragment must be long enough to be meaningful.
const ELISION = /\s*(?:\[\s*(?:\.{3}|…)\s*\]|\(\s*(?:\.{3}|…)\s*\)|\.{3}|…)\s*/;

export function verifyPassage(passage: string, page: string | PreparedPage): VerbatimResult {
  const haystack = typeof page === "string" ? normalizeForMatch(page) : page.normalized;
  const fragments = normalizeForMatch(passage)
    .split(ELISION)
    .map((f) => f.replace(/^["']+|["']+$/g, "").trim())
    .filter((f) => f.length > 0);
  if (fragments.length === 0) return { ok: false, reason: "empty" };
  if (fragments.some((f) => f.length < MIN_FRAGMENT_CHARS))
    return { ok: false, reason: "too_short" };

  let from = 0;
  for (const f of fragments) {
    const at = haystack.indexOf(f, from);
    if (at < 0) return { ok: false, reason: "not_found" };
    from = at + f.length;
  }
  return { ok: true, fragments: fragments.length };
}
