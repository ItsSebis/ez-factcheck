export type Span = [number, number];

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Make quotes, apostrophes and dashes interchangeable so a model's typographic drift still matches. */
function flexible(token: string): string {
  return escapeRe(token)
    .replace(/["“”„«»]/g, '["\\u201C\\u201D\\u201E\\u00AB\\u00BB]')
    .replace(/['‘’]/g, "['\\u2018\\u2019]")
    .replace(/[-–—]/g, "[-\\u2013\\u2014]");
}

const overlaps = (a: Span, b: Span) => a[0] < b[1] && b[0] < a[1];

/**
 * Find a model-supplied quote in the text and return its offsets, or undefined.
 * Offsets are computed here, never trusted from the model. Exact match first, then a
 * whitespace/quote/dash tolerant match. Spans already `taken` are skipped so statements
 * never overlap.
 */
export function locateQuote(text: string, quote: string, taken: readonly Span[]): Span | undefined {
  const q = quote.trim();
  if (!q) return undefined;

  for (let from = 0; ;) {
    const at = text.indexOf(q, from);
    if (at < 0) break;
    const span: Span = [at, at + q.length];
    if (!taken.some((t) => overlaps(t, span))) return span;
    from = at + 1;
  }

  const pattern = q.split(/\s+/).map(flexible).join("\\s+");
  const re = new RegExp(pattern, "g");
  for (const m of text.matchAll(re)) {
    const span: Span = [m.index, m.index + m[0].length];
    if (!taken.some((t) => overlaps(t, span))) return span;
  }
  return undefined;
}
