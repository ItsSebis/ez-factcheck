import type { Verdict } from "./schema.js";

/**
 * The decision table: a pure function from verified evidence to a verdict.
 * No I/O, no clock (the caller passes `now`), no LLM. Heavily unit-tested.
 *
 * Callers must only pass evidence that already (1) comes from an allow-listed source and
 * (2) passed the verbatim check. Irrelevant sources are dropped before this point.
 *
 * Table (first match wins):
 *  - claim not checkable ........................................ vague_guess
 *  - Tier-1 evidence exists:
 *      Tier-1 sources disagree with each other .................. unverifiable
 *      all Tier-1 say supports / contradicts ..................... true / false
 *      all Tier-1 say mixed (and one names the missing context) .. misleading
 *      (a Tier-2 source that disagrees only caps confidence and sets `contested`)
 *  - else Tier-2 evidence exists:
 *      Tier-2 sources disagree with each other .................. unverifiable
 *      fewer than 2 independent origins ......................... unverifiable
 *      >= 2 independent origins all say supports/contradicts/mixed  true / false / misleading
 *  - only Tier-3 evidence ........................................ unverifiable (see-also)
 *  - nothing ..................................................... unverifiable
 *
 * Independence: sources that share an origin (`originId`, default: the site's registrable
 * domain) count once. Tier 3 never decides, it is only returned as `seeAlso`.
 */

export type Stance = "supports" | "contradicts" | "mixed";

export type EvidenceItem = {
  url: string;
  tier: 1 | 2 | 3;
  stance: Stance;
  /** Publication date: ISO-8601 or a prefix of it ("2024", "2024-05"). */
  date?: string;
  /** Set when sources are known to cite the same origin (e.g. both repeat one dpa report). */
  originId?: string;
  /** For stance "mixed": the context that is missing or misrepresented. Needed for "misleading". */
  missingContext?: string;
};

export type ExplanationKey =
  | "vague_guess"
  | "true_tier1"
  | "true_tier2"
  | "false_tier1"
  | "false_tier2"
  | "misleading_tier1"
  | "misleading_tier2"
  | "unverifiable_no_evidence"
  | "unverifiable_only_tier3"
  | "unverifiable_conflict_tier1"
  | "unverifiable_conflict_tier2"
  | "unverifiable_single_tier2"
  | "unverifiable_missing_context";

export type Confidence = "low" | "medium" | "high";

export type Decision<E extends EvidenceItem = EvidenceItem> = {
  verdict: Verdict;
  confidence: Confidence;
  explanationKey: ExplanationKey;
  /** Sources to show with the verdict (max 3, best tier first, one per origin). */
  used: E[];
  /** Tier-3 context, never decisive. */
  seeAlso: E[];
  /** Both sides of a conflict, for display. Only set for conflict keys. */
  conflicting: E[];
  /** The named missing context for "misleading". */
  missingContext?: string;
  flags: {
    /** Every deciding source with a date is older than `maxAgeDays`. */
    outdated: boolean;
    /** A lower-tier source disagrees with the deciding tier. */
    contested: boolean;
    /** None of the deciding sources has a usable date. */
    undated: boolean;
  };
};

export type DecideOptions = {
  /** Injected so the function stays pure. */
  now: Date;
  /** Older evidence is flagged as outdated. Default 730 days. */
  maxAgeDays?: number;
  /**
   * Apply the recency check. Default true. Set false for claims about a past period or a
   * timeless fact, where an old source is exactly right.
   */
  recency?: boolean;
};

export const DEFAULT_MAX_AGE_DAYS = 730;
const MAX_USED = 3;
const MAX_CONFLICTING = 4;
const DAY_MS = 86_400_000;

const TWO_LEVEL_SUFFIXES = new Set(["co.uk", "org.uk", "ac.uk", "gov.uk", "com.au", "co.jp"]);

/** Key used to decide whether two sources are independent. */
export function originKey(item: Pick<EvidenceItem, "url" | "originId">): string {
  if (item.originId) return item.originId.trim().toLowerCase();
  let host: string;
  try {
    host = new URL(item.url).hostname.toLowerCase().replace(/\.$/, "");
  } catch {
    return item.url;
  }
  const labels = host.split(".");
  if (labels.length <= 2) return host;
  const lastTwo = labels.slice(-2).join(".");
  return TWO_LEVEL_SUFFIXES.has(lastTwo) ? labels.slice(-3).join(".") : lastTwo;
}

export function parseEvidenceDate(date: string | undefined): number | undefined {
  if (!date) return undefined;
  const m = /^(\d{4})(?:-(\d{2}))?(?:-(\d{2}))?/.exec(date.trim());
  if (m) {
    const [, y, mo, d] = m;
    const t = Date.UTC(Number(y), mo ? Number(mo) - 1 : 0, d ? Number(d) : 1);
    return Number.isNaN(t) ? undefined : t;
  }
  const t = Date.parse(date);
  return Number.isNaN(t) ? undefined : t;
}

function byQuality(a: EvidenceItem, b: EvidenceItem): number {
  if (a.tier !== b.tier) return a.tier - b.tier;
  const da = parseEvidenceDate(a.date) ?? -Infinity;
  const db = parseEvidenceDate(b.date) ?? -Infinity;
  return db - da; // newer first
}

/** Best item per origin, best first. */
function onePerOrigin<E extends EvidenceItem>(items: readonly E[]): E[] {
  const seen = new Set<string>();
  const out: E[] = [];
  for (const item of [...items].sort(byQuality)) {
    const key = originKey(item);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(item);
  }
  return out;
}

function first<T>(xs: readonly T[]): T {
  const x = xs[0];
  if (x === undefined) throw new Error("expected a non-empty list");
  return x;
}

const VERDICT_BY_STANCE: Record<Stance, "true" | "false" | "misleading"> = {
  supports: "true",
  contradicts: "false",
  mixed: "misleading",
};

function keyFor(stance: Stance, tier: 1 | 2): ExplanationKey {
  return `${VERDICT_BY_STANCE[stance]}_tier${tier}` as ExplanationKey;
}

function lower(c: Confidence): Confidence {
  return c === "high" ? "medium" : "low";
}

export function decide<E extends EvidenceItem>(
  input: { checkable: boolean; evidence: readonly E[] },
  opts: DecideOptions,
): Decision<E> {
  const noFlags = { outdated: false, contested: false, undated: false };
  const empty = {
    used: [] as E[],
    seeAlso: [] as E[],
    conflicting: [] as E[],
    flags: noFlags,
  };

  if (!input.checkable) {
    return {
      ...empty,
      verdict: "vague_guess",
      confidence: "medium",
      explanationKey: "vague_guess",
    };
  }

  const tier1 = input.evidence.filter((e) => e.tier === 1);
  const tier2 = input.evidence.filter((e) => e.tier === 2);
  const seeAlso = onePerOrigin(input.evidence.filter((e) => e.tier === 3)).slice(0, MAX_USED);
  const unverifiable = (
    explanationKey: ExplanationKey,
    conflicting: readonly E[] = [],
  ): Decision<E> => ({
    ...empty,
    seeAlso,
    conflicting: onePerOrigin(conflicting).slice(0, MAX_CONFLICTING),
    verdict: "unverifiable",
    confidence: "low",
    explanationKey,
  });

  let decidingTier: 1 | 2;
  let stance: Stance;

  if (tier1.length > 0) {
    decidingTier = 1;
    const stances = new Set(tier1.map((e) => e.stance));
    if (stances.size > 1) return unverifiable("unverifiable_conflict_tier1", tier1);
    stance = first(tier1).stance;
  } else if (tier2.length > 0) {
    decidingTier = 2;
    const stances = new Set(tier2.map((e) => e.stance));
    if (stances.size > 1) return unverifiable("unverifiable_conflict_tier2", tier2);
    if (new Set(tier2.map(originKey)).size < 2) return unverifiable("unverifiable_single_tier2");
    stance = first(tier2).stance;
  } else {
    return unverifiable(
      seeAlso.length > 0 ? "unverifiable_only_tier3" : "unverifiable_no_evidence",
    );
  }

  // All Tier-1/2 sources that agree with the deciding stance, one per origin.
  const agreeing = onePerOrigin(input.evidence.filter((e) => e.tier <= 2 && e.stance === stance));
  const contested = input.evidence.some((e) => e.tier <= 2 && e.stance !== stance);

  let missingContext: string | undefined;
  if (stance === "mixed") {
    missingContext = agreeing.find((e) => e.missingContext?.trim())?.missingContext?.trim();
    // "misleading" must say what is missing; without it we cannot stand behind the call.
    if (!missingContext) return unverifiable("unverifiable_missing_context", agreeing);
  }

  const origins = agreeing.length;
  const hasTier1 = agreeing.some((e) => e.tier === 1);
  let confidence: Confidence = (hasTier1 && origins >= 2) || origins >= 3 ? "high" : "medium";

  const nowMs = opts.now.getTime();
  const maxAgeMs = (opts.maxAgeDays ?? DEFAULT_MAX_AGE_DAYS) * DAY_MS;
  const dates = agreeing.map((e) => parseEvidenceDate(e.date)).filter((t) => t !== undefined);
  const outdated =
    (opts.recency ?? true) && dates.length > 0 && dates.every((t) => nowMs - t > maxAgeMs);
  const undated = dates.length === 0;

  if (outdated) confidence = lower(confidence);
  if (contested) confidence = lower(confidence);

  return {
    verdict: VERDICT_BY_STANCE[stance],
    confidence,
    explanationKey: keyFor(stance, decidingTier),
    used: agreeing.slice(0, MAX_USED),
    seeAlso,
    conflicting: [],
    ...(missingContext ? { missingContext } : {}),
    flags: { outdated, contested, undated },
  };
}
