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

/** Words that, after a hyphen and a space, continue a list ("Bürger- und Bürgerinnen"), not a split word. */
const LIST_WORDS = /^(?:und|oder|bzw|sowie|beziehungsweise|u\.|and|or)\b/i;

/**
 * Text prepared for matching, with a map back to the original. Differences that are not about
 * wording are folded away: runs of whitespace become one space, and a hyphen that only marks a
 * line break inside a word ("Neuver-\nschuldung", as in copied parliament transcripts and PDFs) is
 * removed, together with the break. The model often returns such words half repaired
 * ("Neuver-schuldung") or whole ("Neuverschuldung"); both fold to the same text.
 * `starts[i]`/`ends[i]` give the original range of folded character i.
 */
export type Folded = { text: string; starts: number[]; ends: number[] };

export function fold(source: string, opts: { lenient?: boolean; squash?: boolean } = {}): Folded {
  const out: string[] = [];
  const starts: number[] = [];
  const ends: number[] = [];
  const push = (ch: string, s: number, e: number) => {
    out.push(ch);
    starts.push(s);
    ends.push(e);
  };
  const isLower = (ch: string | undefined) => !!ch && /\p{Ll}/u.test(ch);
  for (let i = 0; i < source.length;) {
    const ch = source[i] as string;
    if (/\s/.test(ch)) {
      let j = i;
      while (j < source.length && /\s/.test(source[j] as string)) j++;
      // Collapse the run; a lone leading run is kept as one space too (offsets still map back).
      if (opts.squash) {
        if (ends.length > 0) ends[ends.length - 1] = j;
      } else if (out.length > 0 && out[out.length - 1] !== " ") push(" ", i, j);
      else if (out.length > 0) ends[ends.length - 1] = j;
      i = j;
      continue;
    }
    if (ch === "­") {
      i++; // soft hyphen: never visible
      continue;
    }
    if (ch === "-" && isLower(out[out.length - 1])) {
      // Hyphen inside a word: followed at once by a lowercase letter (a half-repaired split), or by a
      // line break and then a lowercase word that is not a list word.
      let j = i + 1;
      let sawBreak = false;
      while (j < source.length && /\s/.test(source[j] as string)) {
        if (source[j] === "\n") sawBreak = true;
        j++;
      }
      const next = source.slice(j, j + 12);
      const attached = j === i + 1 && isLower(source[j]);
      const broken = (sawBreak || opts.lenient) && isLower(source[j]) && !LIST_WORDS.test(next);
      if (attached || broken) {
        // Dropped: the characters at i..j (hyphen and break) belong to the previous letter's range.
        if (ends.length > 0) ends[ends.length - 1] = j;
        i = j;
        continue;
      }
    }
    push(ch, i, i + 1);
    i++;
  }
  // No trailing space.
  while (out.length > 0 && out[out.length - 1] === " ") {
    out.pop();
    starts.pop();
    ends.pop();
  }
  return { text: out.join(""), starts, ends };
}

function spanOf(f: Folded, from: number, to: number): Span {
  return [f.starts[from] as number, f.ends[to - 1] as number];
}

const tokensOf = (s: string) => s.split(/\s+/).filter(Boolean);

/**
 * Find a model-supplied quote in the text and return its offsets, or undefined.
 * Offsets are computed here, never trusted from the model. In order:
 * 1. exact match;
 * 2. match after folding case, whitespace and line-break hyphens, tolerant of quote and dash styles;
 * 3. the same without any whitespace (a model that lost or added spaces), for quotes of 12+ letters;
 * 4. for a long quote (8 words or more) that still does not match, the same fold with only its first
 *    and last 3 words as anchors, when they are found in order at a plausible distance (the model
 *    often skips an interjection such as "(Beifall)" in the middle).
 * Spans already `taken` are skipped so statements never overlap.
 */
export function locateQuote(text: string, quote: string, taken: readonly Span[]): Span | undefined {
  // Models sometimes write a line break as the two characters backslash and n.
  const q = quote.replace(/\\n/g, "\n").trim();
  if (!q) return undefined;

  for (let from = 0; ;) {
    const at = text.indexOf(q, from);
    if (at < 0) break;
    const span: Span = [at, at + q.length];
    if (!taken.some((t) => overlaps(t, span))) return span;
    from = at + 1;
  }

  const ft = fold(text);
  const fq = fold(q, { lenient: true }).text;
  if (!fq) return undefined;
  const pattern = tokensOf(fq).map(flexible).join(" ");
  for (const m of ft.text.matchAll(new RegExp(pattern, "gi"))) {
    const span = spanOf(ft, m.index, m.index + m[0].length);
    if (!taken.some((t) => overlaps(t, span))) return span;
  }

  // Last resort for a quote that lost or gained spaces ("neuenPrunkbau"): compare without any.
  const sq = fold(q, { lenient: true, squash: true }).text;
  if (sq.length >= 12) {
    const fs = fold(text, { squash: true });
    const re = new RegExp(flexible(sq), "gi");
    for (const m of fs.text.matchAll(re)) {
      const span = spanOf(fs, m.index, m.index + m[0].length);
      if (!taken.some((t) => overlaps(t, span))) return span;
    }
  }

  const words = tokensOf(fq);
  if (words.length >= 8) {
    const head = new RegExp(words.slice(0, 3).map(flexible).join(" "), "gi");
    const tail = new RegExp(words.slice(-3).map(flexible).join(" "), "gi");
    const maxLen = Math.ceil(fq.length * 1.6) + 80;
    for (const h of ft.text.matchAll(head)) {
      tail.lastIndex = h.index + h[0].length;
      const t = tail.exec(ft.text);
      if (!t) continue;
      const end = t.index + t[0].length;
      if (end - h.index > maxLen) continue;
      const span = spanOf(ft, h.index, end);
      if (!taken.some((x) => overlaps(x, span))) return span;
    }
  }
  return undefined;
}
