import { PROMPTS } from "../prompts/generated.js";
import type { LLMProvider, Usage } from "../providers/types.js";
import type { Language } from "../schema.js";
import { detectLanguage } from "../language.js";
import { locateQuote, type Span } from "./locate.js";
import { segmentSchema } from "./schemas.js";
import { tag, untrustedBlock } from "./untrusted.js";

/** Models sometimes return the keywords as JSON-array text (`["a","b"]`) or with stray quotes. */
export function normalizeQuery(raw: string | null | undefined): string {
  const text = (raw ?? "").trim();
  if (text.startsWith("[")) {
    try {
      const parsed: unknown = JSON.parse(text);
      if (Array.isArray(parsed) && parsed.every((x) => typeof x === "string"))
        return parsed.join(" ").trim();
    } catch {
      // not valid JSON: fall through to the generic cleanup
    }
  }
  return text
    .replace(/[[\]"“”„]/g, " ")
    .replace(/\s*,\s*/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export type ClaimDraft = {
  id: string;
  /** The text as written (the located quote). */
  quote: string;
  /** Atomized, standalone claim. */
  text: string;
  span: Span;
  checkable: boolean;
  /** The period the claim is about as the model wrote it ("present", "2023", ...); null if timeless. */
  refPeriod: string | null;
  searchQuery: string | null;
};

export type OpinionDraft = {
  id: string;
  quote: string;
  span: Span;
  kind: "value_judgment" | "recommendation" | "interpretation" | "prediction";
};

export type SegmentResult = {
  language: Language;
  /** True when the model said the text is neither German nor English. */
  languageUnsupported: boolean;
  claims: ClaimDraft[];
  opinions: OpinionDraft[];
  /** Statements whose quote could not be found in the text (model paraphrased or invented). */
  droppedUnlocated: number;
  /** Fact claims beyond the per-run cap; not checked. */
  droppedOverCap: number;
};

/** Steps 2 to 4: segment, classify, atomize. Offsets are computed here, not by the model. */
export async function segmentText(args: {
  llm: LLMProvider;
  model: string;
  text: string;
  maxClaims: number;
}): Promise<SegmentResult> {
  const { data } = await args.llm.generateStructured({
    model: args.model,
    system: PROMPTS.segment,
    input: untrustedBlock(tag("document", args.text)),
    schema: segmentSchema,
    schemaName: "segment",
    maxTokens: 8000,
  });

  const taken: Span[] = [];
  const claims: ClaimDraft[] = [];
  const opinions: OpinionDraft[] = [];
  let droppedUnlocated = 0;
  let droppedOverCap = 0;

  for (const s of data.statements) {
    if (s.type === "other") continue;
    if (s.type === "fact_claim" && claims.length >= args.maxClaims) {
      droppedOverCap += 1;
      continue;
    }
    const span = locateQuote(args.text, s.quote, taken);
    if (!span) {
      droppedUnlocated += 1;
      continue;
    }
    taken.push(span);
    const quote = args.text.slice(span[0], span[1]);

    if (s.type === "fact_claim") {
      const text = s.claim?.trim() || quote;
      // A checkable claim without a model-written query falls back to the claim text itself.
      const modelQuery = normalizeQuery(s.search_query);
      // A usable query has real words; a live eval once got ":[" from the model.
      const usableQuery = (modelQuery.match(/\p{L}{2,}/gu) ?? []).length >= 2 ? modelQuery : "";
      const searchQuery = usableQuery || (s.checkable ? text.slice(0, 200) : null);
      claims.push({
        id: `c${claims.length + 1}`,
        quote,
        text,
        span,
        // A checkable claim without any search query cannot be searched.
        checkable: s.checkable && searchQuery !== null,
        refPeriod: s.ref_period?.trim().slice(0, 40) || null,
        searchQuery,
      });
    } else {
      opinions.push({
        id: `o${opinions.length + 1}`,
        quote,
        span,
        kind: s.type === "prediction" ? "prediction" : (s.opinion_kind ?? "interpretation"),
      });
    }
  }

  // The model's language call is wrong now and then on very short texts, so a clear stopword
  // signal overrules it. When the model says "other" and the text is clearly de or en, it is
  // that language after all.
  const detected = detectLanguage(args.text);
  const language: Language = detected ?? (data.language === "de" ? "de" : "en");
  return {
    language,
    languageUnsupported: data.language === "other" && detected === undefined,
    claims,
    opinions,
    droppedUnlocated,
    droppedOverCap,
  };
}

export type { Usage };
