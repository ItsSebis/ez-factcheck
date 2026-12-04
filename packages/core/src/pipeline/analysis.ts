import { PROMPTS } from "../prompts/generated.js";
import type { LLMProvider } from "../providers/types.js";
import { normalizeForMatch } from "../verbatim.js";
import type { OpinionDraft } from "./segment.js";
import { neutralitySchema, opinionsSchema, querySchema } from "./schemas.js";
import { tag, untrustedBlock } from "./untrusted.js";

export type OpinionAnalysis = {
  underlyingAssumption: string;
  howToWeigh: string[];
  howToCriticise: string[];
  questionsToAsk: string[];
};

/** Step 7: one call for all opinions. Opinions the model skips are returned as missing. */
const OPINION_BATCH = 6;

export async function analyzeOpinions(args: {
  llm: LLMProvider;
  model: string;
  opinions: readonly OpinionDraft[];
}): Promise<{ byId: Map<string, OpinionAnalysis>; missing: string[] }> {
  const byId = new Map<string, OpinionAnalysis>();
  if (args.opinions.length === 0) return { byId, missing: [] };

  // Batches: one reply for 25 opinions with four lists each can run past the output limit and come
  // back cut off (unparseable). A failed batch then costs only its own opinions.
  const batches: (typeof args.opinions)[] = [];
  for (let i = 0; i < args.opinions.length; i += OPINION_BATCH)
    batches.push(args.opinions.slice(i, i + OPINION_BATCH));
  const known = new Set(args.opinions.map((o) => o.id));
  const settled = await Promise.allSettled(
    batches.map((batch) =>
      args.llm.generateStructured({
        model: args.model,
        system: PROMPTS.opinions,
        input: untrustedBlock(
          ...batch.map((o) => tag("opinion", o.quote, { id: o.id, kind: o.kind })),
        ),
        schema: opinionsSchema,
        schemaName: "opinions",
        maxTokens: 6000,
      }),
    ),
  );
  // Nothing at all came back: report the problem itself (a bad key or quota must not hide here).
  const firstFailure = settled.find((r) => r.status === "rejected");
  if (firstFailure && settled.every((r) => r.status === "rejected"))
    throw (firstFailure as PromiseRejectedResult).reason;
  for (const r of settled) {
    if (r.status !== "fulfilled") continue;
    for (const o of r.value.data.opinions) {
      const id = o.id.trim();
      if (!known.has(id) || byId.has(id)) continue;
      byId.set(id, {
        underlyingAssumption: o.assumption.trim(),
        howToWeigh: o.how_to_weigh.map((s) => s.trim()).filter(Boolean),
        howToCriticise: o.how_to_criticise.map((s) => s.trim()).filter(Boolean),
        questionsToAsk: o.questions.map((s) => s.trim()).filter(Boolean),
      });
    }
  }
  return { byId, missing: [...known].filter((id) => !byId.has(id)) };
}

/**
 * Neutrality: the one LLM-judged score. Every phrase the model names must really occur in the
 * text; invented phrases are dropped, and with no phrases left there is no penalty
 * (see neutralityGrade).
 */
export async function judgeNeutrality(args: {
  llm: LLMProvider;
  model: string;
  text: string;
}): Promise<{ score: number; phrases: string[] }> {
  const { data } = await args.llm.generateStructured({
    model: args.model,
    system: PROMPTS.neutrality,
    input: untrustedBlock(tag("document", args.text)),
    schema: neutralitySchema,
    schemaName: "neutrality",
    maxTokens: 4000,
  });
  const haystack = normalizeForMatch(args.text);
  const phrases = data.phrases
    .map((p) => p.trim())
    .filter((p) => p.length >= 3 && haystack.includes(normalizeForMatch(p)));
  return { score: data.score, phrases };
}

/** Second-chance search query when the first found no listed source. */
export async function reformulateQuery(args: {
  llm: LLMProvider;
  model: string;
  claimText: string;
  failedQuery: string;
}): Promise<string> {
  const { data } = await args.llm.generateStructured({
    model: args.model,
    system: PROMPTS.query,
    input: untrustedBlock(tag("claim", args.claimText), tag("statement", args.failedQuery)),
    schema: querySchema,
    schemaName: "query",
    maxTokens: 3000,
  });
  return data.query.trim().slice(0, 300);
}
