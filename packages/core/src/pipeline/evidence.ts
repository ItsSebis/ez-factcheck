import { parseEvidenceDate, type EvidenceItem } from "../decide.js";
import { PROMPTS } from "../prompts/generated.js";
import type { LLMProvider } from "../providers/types.js";
import type { ListedHit } from "../search.js";
import { EVIDENCE_MAX_GAP_CHARS, preparePage, verifyPassage } from "../verbatim.js";
import { evidenceSchema } from "./schemas.js";
import { tag, untrustedBlock } from "./untrusted.js";

/** Evidence that survived the allow-list and the verbatim check. */
export type VerifiedEvidence = EvidenceItem & {
  title: string;
  publisher: string;
  passage: string;
};

export type RejectedEvidence = {
  url: string;
  reason:
    | "not_verbatim"
    | "spliced"
    | "irrelevant"
    | "no_text"
    | "unlabelled"
    | "unrelated"
    | "other_period"
    /** For a claim about the present: the passage or page is too old to show how things are now. */
    | "stale";
};

const WORD = /\p{L}{3,}/gu;
const MIN_LABEL_WORDS = 4;
const MIN_TERM_LENGTH = 5;
const STEM = 6;

/**
 * A quote that is mostly numbers and table pipes ("| 2023 | 2 608 672 | 6,2 |") does not say what
 * is measured, so a model can only guess which figure is meant. Require real words in the passage.
 */
export function isLabelledPassage(passage: string): boolean {
  return (passage.match(WORD) ?? []).length >= MIN_LABEL_WORDS;
}

/**
 * The passage must share at least one key term with the claim (words of 5+ letters, compared by
 * their first 6 letters so "Arbeitslosenquote" matches "Arbeitslosenquoten"). A quote about
 * something else cannot contradict or confirm the claim, whatever stance the model reports.
 */
const YEAR = /\b(?:1[5-9]\d\d|20\d\d)\b/g;

/**
 * A passage about a different year cannot confirm or refute a claim about this one (a live eval
 * once read "2021: 5,7 Prozent" as contradicting a claim about 2023). If the claim names years and
 * the passage names years, the passage must name one of the claim's years, or one inside the
 * claim's range ("2020 bis 2022" also covers 2021). A passage without any year is not judged here.
 */
export function coversClaimPeriod(passage: string, claimText: string): boolean {
  const claimYears = (claimText.match(YEAR) ?? []).map(Number);
  const passageYears = (passage.match(YEAR) ?? []).map(Number);
  if (claimYears.length === 0 || passageYears.length === 0) return true;
  const lo = Math.min(...claimYears);
  const hi = Math.max(...claimYears);
  return passageYears.some((y) => (y >= lo && y <= hi) || claimYears.includes(y));
}

/**
 * A claim about the present ("derzeit", "aktuell", "currently") cannot be decided by an old page.
 * Stale when the newest year the passage names is two or more years back, or when the page has a
 * date older than `maxAgeDays`. A live eval gave `false` for "Mindestlohn derzeit mehr als 12 Euro"
 * from a 2023 page saying "derzeit 12 Euro, ab 2024 12,41 Euro": undated, so only the passage showed its age.
 * Costs some recall (a page that only says "seit 1949" is also treated as old); the failure is
 * `unverifiable`, never a wrong verdict.
 */
export function isStaleForPresent(
  passage: string,
  pageDate: string | undefined,
  now: Date,
  maxAgeDays = 730,
): boolean {
  const years = (passage.match(YEAR) ?? []).map(Number);
  if (years.length > 0 && Math.max(...years) <= now.getUTCFullYear() - 2) return true;
  const t = parseEvidenceDate(pageDate);
  return t !== undefined && now.getTime() - t > maxAgeDays * 86_400_000;
}

export function sharesTermWithClaim(passage: string, claimText: string): boolean {
  const stems = (claimText.match(/\p{L}+/gu) ?? [])
    .filter((w) => w.length >= MIN_TERM_LENGTH)
    .map((w) => w.toLowerCase().slice(0, STEM));
  const haystack = passage.toLowerCase();
  return stems.some((stem) => haystack.includes(stem));
}

/**
 * The text the model sees for a hit. The verbatim check runs against exactly this text, so a
 * quote can never be "verified" against text the model did not see. Tavily's snippet is already
 * the relevance-ranked part of the page; raw page text is only a fallback.
 */
export function excerptOf(hit: ListedHit, maxChars: number): string {
  const text = hit.snippet.trim() || hit.content?.trim() || "";
  return text.slice(0, maxChars);
}

/** Step 5, gather: the model reads excerpts and reports stance and a quote; code verifies the quote. */
export async function gatherEvidence(args: {
  llm: LLMProvider;
  model: string;
  claimText: string;
  hits: readonly ListedHit[];
  maxExcerptChars: number;
  /** Set for claims about the present: evidence must not be stale at this time. */
  presentAt?: Date;
}): Promise<{ evidence: VerifiedEvidence[]; rejected: RejectedEvidence[] }> {
  const rejected: RejectedEvidence[] = [];
  const sources: { id: string; hit: ListedHit; excerpt: string }[] = [];
  for (const hit of args.hits) {
    const excerpt = excerptOf(hit, args.maxExcerptChars);
    if (!excerpt) {
      rejected.push({ url: hit.url, reason: "no_text" });
      continue;
    }
    sources.push({ id: String(sources.length + 1), hit, excerpt });
  }
  if (sources.length === 0) return { evidence: [], rejected };

  const { data } = await args.llm.generateStructured({
    model: args.model,
    system: PROMPTS.evidence,
    input: untrustedBlock(
      tag("claim", args.claimText),
      ...sources.map((s) => tag("source", s.excerpt, { id: s.id })),
    ),
    schema: evidenceSchema,
    schemaName: "evidence",
    maxTokens: 6000,
  });

  const evidence: VerifiedEvidence[] = [];
  const seen = new Set<string>();
  for (const out of data.sources) {
    const src = sources.find((s) => s.id === out.id.trim());
    if (!src || seen.has(src.id)) continue; // unknown or repeated ids are ignored
    seen.add(src.id);

    if (out.stance === "irrelevant") {
      rejected.push({ url: src.hit.url, reason: "irrelevant" });
      continue;
    }
    const verbatim = verifyPassage(out.passage, preparePage(src.excerpt), {
      maxGapChars: EVIDENCE_MAX_GAP_CHARS,
    });
    if (!verbatim.ok) {
      rejected.push({
        url: src.hit.url,
        reason: verbatim.reason === "spliced" ? "spliced" : "not_verbatim",
      });
      continue;
    }
    if (!isLabelledPassage(out.passage)) {
      rejected.push({ url: src.hit.url, reason: "unlabelled" });
      continue;
    }
    if (!sharesTermWithClaim(out.passage, args.claimText)) {
      rejected.push({ url: src.hit.url, reason: "unrelated" });
      continue;
    }
    if (!coversClaimPeriod(out.passage, args.claimText)) {
      rejected.push({ url: src.hit.url, reason: "other_period" });
      continue;
    }
    const origin = out.cites_origin?.trim();
    const date = src.hit.publishedDate ?? (out.published?.trim() || undefined);
    if (args.presentAt && isStaleForPresent(out.passage, date, args.presentAt)) {
      rejected.push({ url: src.hit.url, reason: "stale" });
      continue;
    }
    const missing = out.missing_context?.trim();
    evidence.push({
      url: src.hit.url,
      title: src.hit.title,
      publisher: src.hit.host,
      tier: src.hit.entry.tier,
      stance: out.stance,
      passage: out.passage.trim(),
      ...(date ? { date } : {}),
      ...(origin ? { originId: origin } : {}),
      ...(out.stance === "mixed" && missing ? { missingContext: missing } : {}),
    });
  }
  return { evidence, rejected };
}
