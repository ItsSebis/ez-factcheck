import type { Result } from "@ez-factcheck/core";
import type { DebugLog } from "./progress";

/**
 * A verbose report for diagnosing a check: what the reading step found and lost, per claim the
 * search query, what each source said, the verdict before the second review, the problems met, and
 * the model, cost and limitation notes. Made in the browser from the events of this run and the
 * result. It contains the checked text (needed to see why a statement was lost) but never an API
 * key: keys are not part of the result or of any event.
 */
export function toDebugReport(
  result: Result,
  log: DebugLog,
  stats: { searches: number; searchCredits: number } | undefined,
  info: { app?: string; userAgent?: string } = {},
): string {
  const diag = new Map(log.diagnostics.map((d) => [d.claimId, d]));
  const detail = new Map(log.details.map((d) => [d.claimId, d]));
  const warns = new Map<string, DebugLog["warnings"]>();
  for (const w of log.warnings) warns.set(w.claimId, [...(warns.get(w.claimId) ?? []), w]);
  const report = {
    format: "ez-factcheck-debug-report/1",
    note: "Contains the checked text. Contains no API keys. Review before sharing.",
    app: info.app ?? "",
    userAgent: info.userAgent ?? "",
    createdAt: result.meta.createdAt,
    language: result.language,
    meta: result.meta,
    stats: stats ?? null,
    segmentation: log.segmentation ?? null,
    limitations: result.limitations,
    grades: result.grades,
    claims: result.claims.map((c) => ({
      id: c.id,
      text: c.text,
      span: c.span,
      verdict: c.verdict,
      confidence: c.confidence,
      explanation: c.explanation,
      sources: c.sources,
      diagnostics: diag.get(c.id) ?? null,
      search: detail.get(c.id) ?? null,
      problems: warns.get(c.id) ?? [],
    })),
    opinions: result.opinions.length,
    text: result.text,
  };
  return JSON.stringify(report, null, 2);
}
