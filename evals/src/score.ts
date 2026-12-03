import type { Claim, Result, Verdict } from "@ez-factcheck/core";
import type { EvalCase } from "./cases.js";

export const DECISIVE: ReadonlySet<Verdict> = new Set(["true", "false", "misleading"]);

export type ClaimOutcome =
  | { match: string[]; status: "ideal" | "acceptable"; got: Verdict }
  | { match: string[]; status: "wrong"; got: Verdict }
  | { match: string[]; status: "missing"; optional: boolean };

export type CaseScore = {
  pass: boolean;
  /** Reached the ideal verdict on every expected claim (and nothing went wrong). */
  ideal: boolean;
  issues: string[];
  outcomes: ClaimOutcome[];
  /** Decisive verdicts judged against the expectation, and how many were wrong. */
  decisiveJudged: number;
  decisiveWrong: number;
  neutrality: number | null;
};

function claimMatches(result: Result, claim: Claim, match: readonly string[]): boolean {
  const quote = result.text.slice(claim.span[0], claim.span[1]);
  const hay = `${claim.text} ${quote}`.toLowerCase();
  return match.every((m) => hay.includes(m.toLowerCase()));
}

/** Pure scoring of one finished check against its golden expectation. */
export function scoreCase(c: EvalCase, result: Result): CaseScore {
  const issues: string[] = [];
  const outcomes: ClaimOutcome[] = [];
  const used = new Set<string>();
  let decisiveJudged = 0;
  let decisiveWrong = 0;

  for (const exp of c.expect.claims) {
    const found = result.claims.find(
      (cl) => !used.has(cl.id) && claimMatches(result, cl, exp.match),
    );
    if (!found) {
      outcomes.push({ match: exp.match, status: "missing", optional: exp.optional ?? false });
      if (!exp.optional) issues.push(`no claim found for [${exp.match.join(", ")}]`);
      continue;
    }
    used.add(found.id);
    if (exp.refPeriod !== undefined) {
      const okPeriods = Array.isArray(exp.refPeriod) ? exp.refPeriod : [exp.refPeriod];
      if (!okPeriods.includes(found.refPeriod ?? null))
        issues.push(
          `[${exp.match.join(", ")}] refPeriod ${found.refPeriod ?? "none"}, expected ${okPeriods.map((x) => x ?? "none").join(" or ")}`,
        );
    }
    const acceptable = new Set(exp.acceptable ?? exp.verdict);
    for (const v of exp.verdict) acceptable.add(v);
    const got = found.verdict;
    if (DECISIVE.has(got)) decisiveJudged += 1;
    if (exp.verdict.includes(got)) outcomes.push({ match: exp.match, status: "ideal", got });
    else if (acceptable.has(got)) outcomes.push({ match: exp.match, status: "acceptable", got });
    else {
      outcomes.push({ match: exp.match, status: "wrong", got });
      if (DECISIVE.has(got)) decisiveWrong += 1;
      issues.push(`[${exp.match.join(", ")}] got ${got}, expected ${[...acceptable].join(" or ")}`);
    }
  }

  if (c.expect.noDecisiveClaims) {
    for (const cl of result.claims) {
      if (used.has(cl.id)) continue;
      if (DECISIVE.has(cl.verdict)) {
        decisiveJudged += 1;
        decisiveWrong += 1;
        issues.push(`unexpected ${cl.verdict} claim: ${cl.text.slice(0, 80)}`);
      }
    }
  }

  const neutrality = result.grades.neutrality.score;
  const nExp = c.expect.neutrality;
  if (nExp) {
    if (neutrality === null) issues.push("neutrality was not graded");
    else {
      if (nExp.min !== undefined && neutrality < nExp.min)
        issues.push(`neutrality ${neutrality} below ${nExp.min}`);
      if (nExp.max !== undefined && neutrality > nExp.max)
        issues.push(`neutrality ${neutrality} above ${nExp.max}`);
    }
  }

  const oExp = c.expect.opinions;
  if (oExp) {
    const n = result.opinions.length;
    if (oExp.min !== undefined && n < oExp.min)
      issues.push(`${n} opinions, expected at least ${oExp.min}`);
    if (oExp.max !== undefined && n > oExp.max)
      issues.push(`${n} opinions, expected at most ${oExp.max}`);
  }

  if (result.language !== c.language)
    issues.push(`language ${result.language}, expected ${c.language}`);

  return {
    pass: issues.length === 0,
    ideal:
      issues.length === 0 &&
      outcomes.every((o) => o.status === "ideal" || (o.status === "missing" && o.optional)),
    issues,
    outcomes,
    decisiveJudged,
    decisiveWrong,
    neutrality,
  };
}

export type RunRecord = {
  caseId: string;
  /** Set when the check ended in an error event instead of a result. */
  error?: string;
  score?: CaseScore;
};

export type Summary = {
  runs: number;
  failedRuns: number;
  passed: number;
  ideal: number;
  decisiveJudged: number;
  decisiveWrong: number;
  /** decisiveWrong / decisiveJudged; the number that must stay near zero. */
  confidentlyWrongRate: number;
  /** Per case id with more than one run: population standard deviation of the neutrality score. */
  neutralityStdev: Record<string, number>;
};

export function stdev(xs: readonly number[]): number {
  if (xs.length < 2) return 0;
  const mean = xs.reduce((a, b) => a + b, 0) / xs.length;
  return Math.sqrt(xs.reduce((a, b) => a + (b - mean) ** 2, 0) / xs.length);
}

export function summarize(records: readonly RunRecord[]): Summary {
  let passed = 0;
  let ideal = 0;
  let failedRuns = 0;
  let decisiveJudged = 0;
  let decisiveWrong = 0;
  const neutral = new Map<string, number[]>();
  for (const r of records) {
    if (!r.score) {
      failedRuns += 1;
      continue;
    }
    if (r.score.pass) passed += 1;
    if (r.score.ideal) ideal += 1;
    decisiveJudged += r.score.decisiveJudged;
    decisiveWrong += r.score.decisiveWrong;
    if (r.score.neutrality !== null)
      neutral.set(r.caseId, [...(neutral.get(r.caseId) ?? []), r.score.neutrality]);
  }
  const neutralityStdev: Record<string, number> = {};
  for (const [id, xs] of neutral) if (xs.length > 1) neutralityStdev[id] = stdev(xs);
  return {
    runs: records.length,
    failedRuns,
    passed,
    ideal,
    decisiveJudged,
    decisiveWrong,
    confidentlyWrongRate: decisiveJudged === 0 ? 0 : decisiveWrong / decisiveJudged,
    neutralityStdev,
  };
}
