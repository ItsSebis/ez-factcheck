import { PROMPTS } from "../prompts/generated.js";
import { BudgetExceededError } from "../providers/budget.js";
import { ProviderError, type LLMProvider, type Usage } from "../providers/types.js";
import type { Language } from "../schema.js";
import { detectLanguage } from "../language.js";
import { locateQuote, type Span } from "./locate.js";
import { segmentSchema, type SegmentOutput } from "./schemas.js";
import { tag, untrustedBlock } from "./untrusted.js";

/** Models sometimes return the keywords as JSON-array text (`["a","b"]`) or with stray quotes. */
/** Search engines take short queries (Tavily: 400 characters); a longer one is a bug or an attack. */
export const MAX_QUERY_CHARS = 300;

export function normalizeQuery(raw: string | null | undefined): string {
  const text = (raw ?? "").trim();
  if (text.startsWith("[")) {
    try {
      const parsed: unknown = JSON.parse(text);
      if (Array.isArray(parsed) && parsed.every((x) => typeof x === "string"))
        return parsed.join(" ").trim().slice(0, MAX_QUERY_CHARS);
    } catch {
      // not valid JSON: fall through to the generic cleanup
    }
  }
  return text
    .replace(/[[\]"“”„]/g, " ")
    .replace(/\s*,\s*/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, MAX_QUERY_CHARS);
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
  /** Which ones: the model's quote (cut to 200 characters) and what it took them for. For diagnostics and the result's notes. */
  unlocated: { quote: string; type: "fact_claim" | "opinion" | "prediction" }[];
  /** Fact claims beyond the per-run cap; not checked. */
  droppedOverCap: number;
  /** Pieces of a long text whose segmentation failed; their statements are missing. */
  failedChunks: number;
};

/** Long input is segmented in pieces: one big call on 6,000+ characters ran out of tokens or time. */
export const SEGMENT_CHUNK_CHARS = 2500;
/** Up to this length the model runs uncapped; see `longTextEffort`. */
export const SHORT_TEXT_CHARS = 700;
const SEGMENT_CONCURRENCY = 3;

/**
 * Cut text into pieces of at most `max` characters, at paragraph boundaries where possible, else
 * at sentence boundaries, else hard. Returns spans into `text`; pieces never overlap.
 */
export function splitIntoChunks(text: string, max: number): Span[] {
  if (text.length <= max) return text.length > 0 ? [[0, text.length]] : [];
  // 1. Units: paragraphs, then sentences for paragraphs that are too long, then hard cuts.
  const units: Span[] = [];
  const pushUnit = (start: number, end: number): void => {
    for (let s = start; s < end; s += max) units.push([s, Math.min(end, s + max)]);
  };
  const paragraphs = text.matchAll(/[^\n]+(?:\n(?!\s*\n)[^\n]*)*/g);
  for (const m of paragraphs) {
    const start = m.index;
    const end = start + m[0].length;
    if (end - start <= max) {
      units.push([start, end]);
      continue;
    }
    // Too long: one unit per sentence (a sentence longer than max is cut hard).
    let from = start;
    for (const sm of m[0].matchAll(/[.!?…]["”“)]*\s+/g)) {
      const cut = start + sm.index + sm[0].length;
      pushUnit(from, cut);
      from = cut;
    }
    if (from < end) pushUnit(from, end);
  }
  // 2. Greedily join consecutive units while the piece stays within max.
  const chunks: Span[] = [];
  for (const u of units) {
    const last = chunks[chunks.length - 1];
    if (last && u[1] - last[0] <= max) last[1] = u[1];
    else chunks.push([u[0], u[1]]);
  }
  return chunks;
}

type ReasoningEffort = "minimal" | "low" | "medium" | "high";
const FATAL: ReadonlySet<string> = new Set(["invalid_key", "quota_exhausted", "request_limit"]);

async function segmentChunk(
  llm: LLMProvider,
  model: string,
  text: string,
  effort: ReasoningEffort | undefined,
): Promise<SegmentOutput> {
  const { data } = await llm.generateStructured({
    model,
    system: PROMPTS.segment,
    input: untrustedBlock(tag("document", text)),
    schema: segmentSchema,
    schemaName: "segment",
    maxTokens: 8000,
    ...(effort ? { reasoningEffort: effort } : {}),
  });
  return data;
}

/** Steps 2 to 4: segment, classify, atomize. Offsets are computed here, not by the model. */
export async function segmentText(args: {
  llm: LLMProvider;
  model: string;
  text: string;
  maxClaims: number;
  /** Piece size for long input (default SEGMENT_CHUNK_CHARS). */
  chunkChars?: number;
  /**
   * Reasoning cap, applied only above SHORT_TEXT_CHARS. Measured on gpt-5-nano via OpenRouter:
   * uncapped it takes 172 s for 1,200 characters and fails at 2,300; at "low" a 6,700-character
   * page takes 22 s. But "low" dropped the only claim of a one-sentence text in 4 of 10 runs
   * (uncapped: 0 of 10), so short text stays uncapped. See docs/M3-REPORT.md.
   */
  longTextEffort?: ReasoningEffort | undefined;
}): Promise<SegmentResult> {
  const chunks = splitIntoChunks(args.text, args.chunkChars ?? SEGMENT_CHUNK_CHARS);
  if (chunks.length === 0) chunks.push([0, 0]);

  // Pieces are independent calls; a piece that fails for a non-fatal reason is skipped and counted.
  const outputs: (SegmentOutput | undefined)[] = new Array<SegmentOutput | undefined>(
    chunks.length,
  );
  let failedChunks = 0;
  let firstError: unknown;
  for (let i = 0; i < chunks.length; i += SEGMENT_CONCURRENCY) {
    const batch = chunks.slice(i, i + SEGMENT_CONCURRENCY);
    const settled = await Promise.allSettled(
      batch.map(([s, e]) =>
        segmentChunk(
          args.llm,
          args.model,
          args.text.slice(s, e),
          args.text.length > SHORT_TEXT_CHARS ? args.longTextEffort : undefined,
        ),
      ),
    );
    settled.forEach((r, k) => {
      if (r.status === "fulfilled") outputs[i + k] = r.value;
      else {
        const e: unknown = r.reason;
        // Wrong key or no credit: every piece would fail the same way. Stop the run.
        if (e instanceof ProviderError && FATAL.has(e.kind)) throw e;
        if (e instanceof BudgetExceededError) throw e;
        failedChunks += 1;
        firstError ??= e;
      }
    });
  }
  if (failedChunks === chunks.length) throw firstError;

  const claims: ClaimDraft[] = [];
  const opinions: OpinionDraft[] = [];
  let droppedUnlocated = 0;
  let droppedOverCap = 0;
  const unlocated: SegmentResult["unlocated"] = [];

  chunks.forEach(([offset, end], ci) => {
    const data = outputs[ci];
    if (!data) return;
    const chunkText = args.text.slice(offset, end);
    const taken: Span[] = [];
    for (const s of data.statements) {
      if (s.type === "other") continue;
      if (s.type === "fact_claim" && claims.length >= args.maxClaims) {
        droppedOverCap += 1;
        continue;
      }
      const local = locateQuote(chunkText, s.quote, taken);
      if (!local) {
        droppedUnlocated += 1;
        unlocated.push({
          quote: s.quote.trim().slice(0, 200),
          type:
            s.type === "fact_claim"
              ? "fact_claim"
              : s.type === "prediction"
                ? "prediction"
                : "opinion",
        });
        continue;
      }
      taken.push(local);
      const span: Span = [local[0] + offset, local[1] + offset];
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
  });

  // The model's language call is wrong now and then on very short texts, so a clear stopword
  // signal overrules it. When the model says "other" and the text is clearly de or en, it is
  // that language after all.
  const detected = detectLanguage(args.text);
  const modelLangs = outputs.flatMap((o) => (o ? [o.language] : []));
  const modelLang = modelLangs.find((l) => l !== "other") ?? "other";
  const language: Language = detected ?? (modelLang === "de" ? "de" : "en");
  return {
    language,
    languageUnsupported: modelLang === "other" && detected === undefined,
    claims,
    opinions,
    droppedUnlocated,
    unlocated,
    droppedOverCap,
    failedChunks,
  };
}

export type { Usage };
