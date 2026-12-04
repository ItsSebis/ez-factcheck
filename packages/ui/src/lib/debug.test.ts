import { describe, expect, it } from "vitest";
import { fixtures, type CheckEvent } from "@ez-factcheck/core";
import { toDebugReport } from "./debug";
import { reduceRun, type RunState } from "./progress";

const result = fixtures[0]!.result;
const id = result.claims[0]!.id;
const events: CheckEvent[] = [
  { type: "stage", stage: "segmenting" },
  {
    type: "segmentation",
    language: "de",
    textLength: 100,
    claims: 1,
    opinions: 0,
    overCap: 2,
    failedChunks: 0,
    unlocated: [{ quote: "Regie-rung", type: "fact_claim" }],
  },
  { type: "warning", claimId: id, kind: "network", message: "x", provider: "brave" },
  {
    type: "claim_diagnostics",
    claimId: id,
    explanationKey: "vague_guess",
    searches: 1,
    evidenceKept: 0,
    rejected: [{ host: "a.de", reason: "quote_not_found" }],
  },
  {
    type: "claim_debug",
    claimId: id,
    query: "haushalt 2027",
    kept: [],
    decided: "false",
  },
  { type: "result", result, stats: { searches: 3, searchCredits: 3 } },
];

describe("debug report", () => {
  const state = events.reduce<RunState>(reduceRun, { status: "idle" });
  it("keeps the events of the run until the result", () => {
    expect(state.status).toBe("done");
    if (state.status !== "done") return;
    expect(state.log.warnings).toHaveLength(1);
    expect(state.log.diagnostics).toHaveLength(1);
    expect(state.log.segmentation?.unlocated[0]?.quote).toBe("Regie-rung");
  });
  it("puts what was lost, the query and the problems per claim into one JSON, and no keys", () => {
    if (state.status !== "done") throw new Error("not done");
    const text = toDebugReport(result, state.log, state.stats, { app: "https://x.test" });
    const r = JSON.parse(text);
    expect(r.segmentation.overCap).toBe(2);
    expect(r.segmentation.unlocated[0].quote).toBe("Regie-rung");
    expect(r.claims[0].search.query).toBe("haushalt 2027");
    expect(r.claims[0].search.decided).toBe("false");
    expect(r.claims[0].problems[0]).toMatchObject({ kind: "network", provider: "brave" });
    expect(r.text).toBe(result.text);
    expect({ ...r, note: "" }).not.toMatchObject({ llmKey: expect.anything() });
    expect(text.replace(r.note, "")).not.toMatch(/sk-or-|x-llm-key|x-search-key/i);
  });
  it("works without a log (a result that was not checked in this session)", () => {
    const r = JSON.parse(
      toDebugReport(result, { warnings: [], diagnostics: [], details: [] }, undefined),
    );
    expect(r.segmentation).toBeNull();
    expect(r.claims[0].diagnostics).toBeNull();
  });
});
