import type { GenerateArgs, LLMProvider, Usage } from "./types.js";

/** Hard per-run limits (PLAN.md section 2: cost and abuse control). */
export type BudgetLimits = {
  /** Input plus output tokens across all LLM calls of one check. */
  maxTokens: number;
  /** Search calls per check (PLAN.md default about 25). */
  maxSearches: number;
  /** Optional USD ceiling, only enforced when the provider reports cost. */
  maxUsd?: number;
};

export class BudgetExceededError extends Error {
  override readonly name = "BudgetExceededError";
  constructor(
    readonly resource: "tokens" | "searches" | "usd",
    message: string,
  ) {
    super(message);
  }
}

/** Rough input estimate used only to refuse a call that could not fit. Real usage replaces it afterwards. */
export function estimateInputTokens(system: string, input: GenerateArgs<unknown>["input"]): number {
  const chars =
    system.length +
    (typeof input === "string"
      ? input.length
      : input.reduce((n, p) => n + (p.type === "text" ? p.text.length : 1500), 0));
  return Math.ceil(chars / 3);
}

export class RunBudget {
  tokensUsed = 0;
  inputTokens = 0;
  outputTokens = 0;
  searchesUsed = 0;
  searchCredits = 0;
  costUsd = 0;
  /** True once any provider reported a cost, so a zero total can be told from "unknown". */
  costReported = false;

  constructor(readonly limits: BudgetLimits) {}

  get remainingTokens(): number {
    return Math.max(0, this.limits.maxTokens - this.tokensUsed);
  }

  /** Throws if a call that may use `estimatedTotal` tokens would exceed the budget. */
  assertCanSpendTokens(estimatedTotal: number): void {
    if (this.tokensUsed + estimatedTotal > this.limits.maxTokens)
      throw new BudgetExceededError(
        "tokens",
        `Token budget of ${this.limits.maxTokens} would be exceeded (${this.tokensUsed} used)`,
      );
    if (this.limits.maxUsd !== undefined && this.costReported && this.costUsd >= this.limits.maxUsd)
      throw new BudgetExceededError("usd", `Cost budget of $${this.limits.maxUsd} reached`);
  }

  recordUsage(u: Usage): void {
    this.tokensUsed += u.inputTokens + u.outputTokens;
    this.inputTokens += u.inputTokens;
    this.outputTokens += u.outputTokens;
    if (u.costUsd !== undefined) {
      this.costUsd += u.costUsd;
      this.costReported = true;
    }
  }

  /** Reserve one search. Returns false (never throws) so callers can degrade to "unverifiable". */
  tryReserveSearch(): boolean {
    if (this.searchesUsed >= this.limits.maxSearches) return false;
    this.searchesUsed += 1;
    return true;
  }

  recordSearchCredits(credits: number): void {
    this.searchCredits += credits;
  }
}

/** Wrap a provider so every call is checked against, and recorded in, the run budget. */
export function withBudget(provider: LLMProvider, budget: RunBudget): LLMProvider {
  return {
    id: provider.id,
    supportsVision: provider.supportsVision,
    async generateStructured<T>(args: GenerateArgs<T>) {
      budget.assertCanSpendTokens(estimateInputTokens(args.system, args.input) + args.maxTokens);
      const out = await provider.generateStructured(args);
      budget.recordUsage(out.usage);
      return out;
    },
  };
}
