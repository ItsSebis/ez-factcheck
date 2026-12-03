/**
 * The time period a claim is about. The model gives a short string ("present", "2023",
 * "2020-2022", or null for timeless claims); this module turns it into something code can use.
 * It decides whether the recency check applies: old sources are only a problem for claims about
 * the present, never for claims about a past year.
 */
export type RefPeriod =
  { kind: "present" } | { kind: "past"; from: number; to: number } | { kind: "none" };

const PRESENT_WORDS =
  /\b(present|now|current|currently|today|recent|recently|this year|aktuell\w*|derzeit\w*|heute|jetzt|momentan\w*|dieses jahr|zurzeit)\b/i;

/** Lenient on purpose: models write "2023", "FY 2023", "2020 bis 2022", "aktuell", and so on. */
export function parseRefPeriod(raw: string | null | undefined, now: Date): RefPeriod {
  const text = (raw ?? "").trim();
  if (!text) return { kind: "none" };
  if (PRESENT_WORDS.test(text)) return { kind: "present" };
  const years = (text.match(/\b(?:1[5-9]\d\d|20\d\d)\b/g) ?? []).map(Number);
  if (years.length === 0) return { kind: "none" };
  const from = Math.min(...years);
  const to = Math.max(...years);
  // A claim about the current year is a claim about the present.
  if (to >= now.getUTCFullYear()) return { kind: "present" };
  return { kind: "past", from, to };
}

/** Compact form stored on the claim: "present", "2023" or "2020-2022". Undefined when none. */
export function formatRefPeriod(p: RefPeriod): string | undefined {
  if (p.kind === "present") return "present";
  if (p.kind === "past") return p.from === p.to ? String(p.from) : `${p.from}-${p.to}`;
  return undefined;
}
