import { describe, expect, it } from "vitest";
import { z } from "zod";
import { BudgetExceededError, RunBudget, estimateInputTokens, withBudget } from "./budget.js";
import type { LLMProvider } from "./types.js";

const schema = z.object({ ok: z.boolean() });
function fake(
  usage = { inputTokens: 300, outputTokens: 100, reported: true as const },
): LLMProvider & { calls: number } {
  const p = {
    id: "fake",
    supportsVision: false,
    calls: 0,
    async generateStructured() {
      p.calls += 1;
      return { data: { ok: true } as never, usage };
    },
  };
  return p;
}
const call = (p: LLMProvider, maxTokens = 200) =>
  p.generateStructured({ model: "m", system: "s", input: "hello", schema, maxTokens });

describe("RunBudget / withBudget", () => {
  it("records usage from every call", async () => {
    const b = new RunBudget({ maxTokens: 5000, maxSearches: 5 });
    const p = withBudget(fake(), b);
    await call(p);
    await call(p);
    expect(b.tokensUsed).toBe(800);
    expect(b.remainingTokens).toBe(4200);
  });
  it("refuses a call that could exceed the budget, before contacting the provider", async () => {
    const inner = fake();
    const b = new RunBudget({ maxTokens: 450, maxSearches: 5 });
    const p = withBudget(inner, b);
    await call(p, 100);
    await expect(call(p, 200)).rejects.toBeInstanceOf(BudgetExceededError);
    expect(inner.calls).toBe(1);
  });
  it("tracks reported cost and stops at the USD ceiling", async () => {
    const b = new RunBudget({ maxTokens: 1e6, maxSearches: 5, maxUsd: 0.01 });
    const p = withBudget(fake({ inputTokens: 1, outputTokens: 1, costUsd: 0.02 } as never), b);
    await call(p);
    expect(b.costReported).toBe(true);
    await expect(call(p)).rejects.toMatchObject({ resource: "usd" });
  });
  it("limits searches and returns false instead of throwing", () => {
    const b = new RunBudget({ maxTokens: 1, maxSearches: 2 });
    expect([b.tryReserveSearch(), b.tryReserveSearch(), b.tryReserveSearch()]).toEqual([
      true,
      true,
      false,
    ]);
    expect(b.searchesUsed).toBe(2);
  });
  it("estimates input size, counting images", () => {
    expect(estimateInputTokens("abc", "defghi")).toBe(3);
    expect(
      estimateInputTokens("", [{ type: "image", mimeType: "image/png", dataBase64: "x" }]),
    ).toBe(500);
  });
});
