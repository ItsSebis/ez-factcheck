import { describe, expect, it } from "vitest";
import type { LLMProvider } from "../providers/types.js";
import { analyzeOpinions } from "./analysis.js";

const opinions = Array.from({ length: 14 }, (_, i) => ({
  id: `o${i + 1}`,
  quote: `Meinung ${i + 1}`,
  span: [0, 1] as [number, number],
  kind: "value_judgment" as const,
}));

/** Answers each batch for the ids it was shown; `failOn` makes the batch that contains it unparseable. */
function llm(failOn?: string): LLMProvider {
  return {
    id: "stub",
    supportsVision: false,
    async generateStructured(args) {
      const input = String((args as { input: string }).input);
      const ids = [...input.matchAll(/id="(o\d+)"/g)].map((m) => m[1] as string);
      if (failOn && ids.includes(failOn)) throw new Error("not parseable JSON");
      const data = {
        opinions: ids.map((id) => ({
          id,
          assumption: "a",
          how_to_weigh: ["w"],
          how_to_criticise: ["c"],
          questions: ["q"],
        })),
      };
      return {
        data: (args as { schema: { parse(d: unknown): unknown } }).schema.parse(data) as never,
        usage: { inputTokens: 1, outputTokens: 1 } as never,
      };
    },
  };
}

describe("analyzeOpinions", () => {
  it("analyses every opinion across batches", async () => {
    const r = await analyzeOpinions({ llm: llm(), model: "m", opinions });
    expect(r.byId.size).toBe(14);
    expect(r.missing).toEqual([]);
  });
  it("a failed batch only loses its own opinions", async () => {
    const r = await analyzeOpinions({ llm: llm("o8"), model: "m", opinions });
    expect(r.byId.has("o1")).toBe(true);
    expect(r.missing.length).toBeGreaterThan(0);
    expect(r.missing).toContain("o8");
    expect(r.missing.length).toBeLessThan(14);
  });
  it("rethrows when every batch fails", async () => {
    const bad: LLMProvider = {
      id: "x",
      supportsVision: false,
      async generateStructured() {
        throw new Error("boom");
      },
    };
    await expect(analyzeOpinions({ llm: bad, model: "m", opinions })).rejects.toThrow("boom");
  });
});
