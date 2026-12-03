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
export async function analyzeOpinions(args: {
  llm: LLMProvider;
  model: string;
  opinions: readonly OpinionDraft[];
}): Promise<{ byId: Map<string, OpinionAnalysis>; missing: string[] }> {
  const byId = new Map<string, OpinionAnalysis>();
  if (args.opinions.length === 0) return { byId, missing: [] };

  const { data } = await args.llm.generateStructured({
    model: args.model,
    system: PROMPTS.opinions,
    input: untrustedBlock(
      ...args.opinions.map((o) => tag("opinion", o.quote, { id: o.id, kind: o.kind })),
    ),
    schema: opinionsSchema,
    schemaName: "opinions",
    maxTokens: 6000,
  });

  const known = new Set(args.opinions.map((o) => o.id));
  for (const o of data.opinions) {
    const id = o.id.trim();
    if (!known.has(id) || byId.has(id)) continue;
    byId.set(id, {
      underlyingAssumption: o.assumption.trim(),
      howToWeigh: o.how_to_weigh.map((s) => s.trim()).filter(Boolean),
      howToCriticise: o.how_to_criticise.map((s) => s.trim()).filter(Boolean),
      questionsToAsk: o.questions.map((s) => s.trim()).filter(Boolean),
    });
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
