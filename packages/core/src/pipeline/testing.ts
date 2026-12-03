import type { z } from "zod";
import type { GenerateArgs, LLMProvider, SearchHit, SearchProvider } from "../providers/types.js";

export type StubCall = {
  schemaName: string;
  system: string;
  input: string;
  reasoningEffort?: string | undefined;
};

/**
 * A scripted LLM: handlers are keyed by the step's schemaName and return raw model output,
 * which is then validated with the step's own schema exactly like the real adapter does.
 */
export function stubLLM(
  handlers: Record<string, (call: StubCall) => unknown>,
  tokensPerCall = 100,
  supportsVision = false,
): LLMProvider & { calls: StubCall[] } {
  const calls: StubCall[] = [];
  return {
    id: "stub",
    supportsVision,
    calls,
    async generateStructured<T>(args: GenerateArgs<T>) {
      const call: StubCall = {
        schemaName: args.schemaName ?? "",
        system: args.system,
        input: typeof args.input === "string" ? args.input : JSON.stringify(args.input),
        reasoningEffort: args.reasoningEffort,
      };
      calls.push(call);
      const handler = handlers[call.schemaName];
      if (!handler) throw new Error(`stubLLM: no handler for ${call.schemaName}`);
      const data = (args.schema as z.ZodType<T>).parse(handler(call));
      return {
        data,
        usage: { inputTokens: tokensPerCall, outputTokens: tokensPerCall / 2, reported: true },
      };
    },
  };
}

export function stubSearch(
  byQuery: Record<string, SearchHit[]>,
): SearchProvider & { queries: string[] } {
  const queries: string[] = [];
  return {
    id: "stub-search",
    queries,
    async search(query) {
      queries.push(query);
      return { hits: byQuery[query] ?? [], credits: 1 };
    },
  };
}
