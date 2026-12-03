import type { CheckEvent, CheckStage, Result } from "@ez-factcheck/core";

export type RunState =
  | { status: "idle" }
  | {
      status: "running";
      stage: CheckStage;
      claims?: number;
      done: number;
      total: number;
      warnings: number;
    }
  | {
      status: "done";
      result: Result;
      stats: { searches: number; searchCredits: number };
      warnings: number;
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
        } satisfies RunState);
  switch (ev.type) {
    case "stage":
      return { ...running, stage: ev.stage };
    case "claims_found":
      return { ...running, claims: ev.claims, total: ev.claims };
    case "claim_checked":
      return { ...running, done: ev.done, total: ev.total };
    case "warning":
      return { ...running, warnings: running.warnings + 1 };
    case "result":
      return {
        status: "done",
        result: ev.result,
        stats: ev.stats,
        warnings: state.status === "running" ? state.warnings : 0,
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
