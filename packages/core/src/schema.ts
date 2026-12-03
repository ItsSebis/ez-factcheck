import { z } from "zod";

export const verdictSchema = z.enum(["true", "false", "misleading", "unverifiable", "vague_guess"]);
export type Verdict = z.infer<typeof verdictSchema>;
export const VERDICTS = verdictSchema.options;

export const languageSchema = z.enum(["de", "en"]);
export type Language = z.infer<typeof languageSchema>;

const spanSchema = z
  .tuple([z.number().int().nonnegative(), z.number().int().nonnegative()])
  .refine(([start, end]) => end > start, "span end must be after start");

export const sourceSchema = z.object({
  title: z.string(),
  publisher: z.string(),
  /** http(s) only: a stored or shared result is data, and `javascript:` must never become a link. */
  url: z.url({ protocol: /^https?$/ }),
  date: z.string().optional(),
  tier: z.union([z.literal(1), z.literal(2), z.literal(3)]),
  stance: z.enum(["supports", "contradicts", "mixed"]),
  /** Verbatim passage, verified against the fetched page text in code (M2). */
  passage: z.string().min(1),
});
export type Source = z.infer<typeof sourceSchema>;

export const claimSchema = z.object({
  id: z.string(),
  /** Atomized, decontextualized claim. */
  text: z.string(),
  /**
   * The period the claim is about: "present", a year ("2023") or a range ("2020-2022").
   * Absent for timeless claims. Only claims about the present are checked for outdated sources.
   */
  refPeriod: z.string().optional(),
  /** Offsets into `Result.text`. */
  span: spanSchema,
  verdict: verdictSchema,
  confidence: z.enum(["low", "medium", "high"]),
  explanation: z.string(),
  sources: z.array(sourceSchema).max(3),
});
export type Claim = z.infer<typeof claimSchema>;

export const opinionSchema = z.object({
  id: z.string(),
  text: z.string(),
  span: spanSchema,
  kind: z.enum(["value_judgment", "recommendation", "interpretation", "prediction"]),
  underlyingAssumption: z.string(),
  howToWeigh: z.array(z.string()),
  howToCriticise: z.array(z.string()),
  questionsToAsk: z.array(z.string()),
});
export type Opinion = z.infer<typeof opinionSchema>;

/** `score` is 0 to 100, or null when there is too little to grade. `why` shows the maths. */
export const gradeSchema = z.object({
  score: z.number().min(0).max(100).nullable(),
  why: z.string(),
  basedOn: z.number().int().nonnegative().optional(),
});
export type Grade = z.infer<typeof gradeSchema>;

/** Where the checked text came from (PLAN.md M3). Optional so older results and fixtures stay valid. */
export const sourceNoteSchema = z.enum(["truncated", "paywall_partial", "image_uncertain"]);
export type SourceNote = z.infer<typeof sourceNoteSchema>;
export const sourceInfoSchema = z.object({
  kind: z.enum(["text", "url", "image"]),
  url: z.string().optional(),
  title: z.string().optional(),
  publisher: z.string().optional(),
  author: z.string().optional(),
  /** ISO date for pages; as shown in the screenshot for images. */
  date: z.string().optional(),
  platform: z.string().optional(),
  handle: z.string().optional(),
  engagement: z.string().optional(),
  context: z.string().optional(),
  notes: z.array(sourceNoteSchema).default([]),
});
export type SourceInfo = z.infer<typeof sourceInfoSchema>;

export const resultSchema = z
  .object({
    language: languageSchema,
    /** Normalized input text that all spans refer to. */
    text: z.string(),
    claims: z.array(claimSchema),
    opinions: z.array(opinionSchema),
    grades: z.object({
      factfulness: gradeSchema,
      neutrality: gradeSchema,
      opinionShare: gradeSchema,
    }),
    summary: z.string(),
    limitations: z.array(z.string()),
    meta: z.object({
      createdAt: z.string(),
      providerId: z.string(),
      modelVersions: z.record(z.string(), z.string()),
      sourcePolicyVersion: z.string(),
      source: sourceInfoSchema.optional(),
      cost: z
        .object({
          inputTokens: z.number().int().nonnegative(),
          outputTokens: z.number().int().nonnegative(),
          estimatedUsd: z.number().nonnegative().optional(),
        })
        .optional(),
    }),
  })
  .superRefine((r, ctx) => {
    const items = [
      ...r.claims.map((c) => ({ id: c.id, span: c.span })),
      ...r.opinions.map((o) => ({ id: o.id, span: o.span })),
    ].sort((a, b) => a.span[0] - b.span[0]);
    const ids = new Set<string>();
    let prevEnd = 0;
    for (const item of items) {
      if (ids.has(item.id)) ctx.addIssue({ code: "custom", message: `duplicate id ${item.id}` });
      ids.add(item.id);
      if (item.span[1] > r.text.length)
        ctx.addIssue({ code: "custom", message: `span of ${item.id} exceeds text` });
      if (item.span[0] < prevEnd)
        ctx.addIssue({ code: "custom", message: `span of ${item.id} overlaps another` });
      prevEnd = Math.max(prevEnd, item.span[1]);
    }
  });
export type Result = z.infer<typeof resultSchema>;

/** Letter for a 0-100 score. Used for factfulness and neutrality, not for opinion share. */
export function gradeLetter(score: number | null): "A" | "B" | "C" | "D" | "E" | null {
  if (score === null) return null;
  if (score >= 85) return "A";
  if (score >= 70) return "B";
  if (score >= 55) return "C";
  if (score >= 40) return "D";
  return "E";
}
