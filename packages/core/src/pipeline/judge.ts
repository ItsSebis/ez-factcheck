import type { Verdict } from "../schema.js";
import { PROMPTS } from "../prompts/generated.js";
import type { LLMProvider } from "../providers/types.js";
import type { VerifiedEvidence } from "./evidence.js";
import { judgeSchema } from "./schemas.js";
import { tag, untrustedBlock } from "./untrusted.js";

/**
 * Step 6: a separate call that sees only the claim, the proposed verdict and the quoted
 * passages. It never sees the user's text or framing. A "no" downgrades the verdict.
 */
export async function judgeVerdict(args: {
  llm: LLMProvider;
  model: string;
  claimText: string;
  verdict: Extract<Verdict, "true" | "false" | "misleading">;
  missingContext?: string;
  sources: readonly VerifiedEvidence[];
}): Promise<{ supportsVerdict: boolean; reason: string }> {
  const { data } = await args.llm.generateStructured({
    model: args.model,
    system: PROMPTS.judge,
    input: untrustedBlock(
      tag("claim", args.claimText),
      `<verdict>${args.verdict}</verdict>`,
      ...(args.missingContext
        ? [tag("passage", `Stated missing context: ${args.missingContext}`)]
        : []),
      ...args.sources.map(
        (s, i) =>
          `<source id="${i + 1}"${s.date ? ` date="${s.date.replace(/[^\w:.+-]/g, "")}"` : ""}>` +
          `${tag("title", s.title)}${tag("passage", s.passage)}</source>`,
      ),
    ),
    schema: judgeSchema,
    schemaName: "judge",
    maxTokens: 4000,
  });
  return { supportsVerdict: data.supports_verdict, reason: data.reason };
}
