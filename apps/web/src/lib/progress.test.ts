import { describe, expect, it } from "vitest";
import { fixtures, type CheckEvent } from "@ez-factcheck/core";
import { reduceRun, type RunState } from "./progress";

const result = fixtures[0]!.result;
const run = (events: CheckEvent[]) => events.reduce<RunState>(reduceRun, { status: "idle" });

describe("reduceRun", () => {
  it("tracks stage, claim progress and warnings, then finishes with the result", () => {
    const mid = run([
      { type: "stage", stage: "segmenting" },
      { type: "claims_found", claims: 3, opinions: 1 },
      { type: "stage", stage: "checking" },
      { type: "warning", claimId: "c1", kind: "timeout", message: "x" },
      { type: "claim_checked", done: 1, total: 3, claim: result.claims[0]! },
    ]);
    expect(mid).toMatchObject({
      status: "running",
      stage: "checking",
      done: 1,
      total: 3,
      warnings: 1,
    });
    const done = reduceRun(mid, {
      type: "result",
      result,
      stats: { searches: 2, searchCredits: 2 },
    });
    expect(done).toMatchObject({ status: "done", warnings: 1, stats: { searches: 2 } });
  });

  it("an error event ends the run with its kind", () => {
    expect(run([{ type: "error", error: { kind: "invalid_key", message: "no" } }])).toEqual({
      status: "error",
      kind: "invalid_key",
      message: "no",
    });
  });
});
