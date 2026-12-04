import type { CheckEvent, CheckStage, Result } from "@ez-factcheck/core";

/** Events kept for the debug report. They hold hosts, reason codes and cut-off quotes, never keys. */
export type DebugLog = {
  segmentation?: Extract<CheckEvent, { type: "segmentation" }>;
  warnings: Extract<CheckEvent, { type: "warning" }>[];
  diagnostics: Extract<CheckEvent, { type: "claim_diagnostics" }>[];
  details: Extract<CheckEvent, { type: "claim_debug" }>[];
};

export type RunState =
  | { status: "idle" }
  | {
      status: "running";
      stage: CheckStage;
      claims?: number;
      done: number;
      total: number;
      warnings: number;
      log: DebugLog;
    }
  | {
      status: "done";
      result: Result;
      stats: { searches: number; searchCredits: number };
      warnings: number;
      log: DebugLog;
    }
  | { status: "error"; kind: string; message: string; problem?: string };

/** Fold one pipeline event into the UI state. Pure, so it is easy to test. */
export function reduceRun(state: RunState, ev: CheckEvent): RunState {
  const running =
    state.status === "running"
      ? state
      : ({
          status: "running",
          stage: "reading",
          done: 0,
          total: 0,
          warnings: 0,
          log: { warnings: [], diagnostics: [], details: [] },
        } satisfies RunState);
  switch (ev.type) {
    case "stage":
      return { ...running, stage: ev.stage };
    case "claims_found":
      return { ...running, claims: ev.claims, total: ev.claims };
    case "claim_checked":
      return { ...running, done: ev.done, total: ev.total };
    case "warning":
      return {
        ...running,
        warnings: running.warnings + 1,
        log: { ...running.log, warnings: [...running.log.warnings, ev] },
      };
    case "segmentation":
      return { ...running, log: { ...running.log, segmentation: ev } };
    case "claim_debug":
      return { ...running, log: { ...running.log, details: [...running.log.details, ev] } };
    case "claim_diagnostics":
      return {
        ...running,
        log: { ...running.log, diagnostics: [...running.log.diagnostics, ev] },
      };
    case "result":
      return {
        status: "done",
        result: ev.result,
        stats: ev.stats,
        warnings: state.status === "running" ? state.warnings : 0,
        log:
          state.status === "running" ? state.log : { warnings: [], diagnostics: [], details: [] },
      };
    case "error":
      return {
        status: "error",
        kind: ev.error.kind,
        message: ev.error.message,
        ...(ev.error.problem ? { problem: ev.error.problem } : {}),
      };
    default:
      return state;
  }
}
