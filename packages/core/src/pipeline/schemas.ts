import { z } from "zod";

/**
 * Structured-output schemas for each LLM step. Written for strict json_schema mode:
 * every field is required (use null, not "optional"), no defaults.
 */

export const segmentSchema = z.object({
  language: z.enum(["de", "en", "other"]),
  statements: z.array(
    z.object({
      quote: z.string(),
      type: z.enum(["fact_claim", "opinion", "prediction", "other"]),
      claim: z.string().nullable(),
      checkable: z.boolean(),
      ref_period: z.string().nullable(),
      search_query: z.string().nullable(),
      opinion_kind: z.enum(["value_judgment", "recommendation", "interpretation"]).nullable(),
      rationale: z.string(),
    }),
  ),
});
export type SegmentOutput = z.infer<typeof segmentSchema>;

export const evidenceSchema = z.object({
  sources: z.array(
    z.object({
      id: z.string(),
      stance: z.enum(["supports", "contradicts", "mixed", "irrelevant"]),
      passage: z.string(),
      missing_context: z.string().nullable(),
      published: z.string().nullable(),
      cites_origin: z.string().nullable(),
    }),
  ),
});
export type EvidenceOutput = z.infer<typeof evidenceSchema>;

export const judgeSchema = z.object({
  supports_verdict: z.boolean(),
  reason: z.string(),
});

export const opinionsSchema = z.object({
  opinions: z.array(
    z.object({
      id: z.string(),
      assumption: z.string(),
      how_to_weigh: z.array(z.string()),
      how_to_criticise: z.array(z.string()),
      questions: z.array(z.string()),
    }),
  ),
});

export const neutralitySchema = z.object({
  phrases: z.array(z.string()),
  score: z.number(),
});

export const querySchema = z.object({ query: z.string() });

export const transcribeSchema = z.object({
  readable: z.boolean(),
  text: z.string(),
  platform: z.string().nullable(),
  author: z.string().nullable(),
  handle: z.string().nullable(),
  date: z.string().nullable(),
  engagement: z.string().nullable(),
  context: z.string().nullable(),
  uncertain: z.boolean(),
});
export type TranscribeOutput = z.infer<typeof transcribeSchema>;

export const assessSchema = z.object({
  neutrality: z.string(),
  track_record: z.string(),
  transparency: z.string(),
  nature: z.enum(["primary", "secondary", "mixed", "unclear"]),
  evidence: z.array(
    z.object({
      about: z.enum(["neutrality", "track_record", "transparency", "nature"]),
      quote: z.string(),
      url: z.string(),
    }),
  ),
  proposed_tier: z.enum(["1", "2", "3", "unclear"]),
  proposed_region: z.enum(["de", "eu", "int", "us", "uk", "unclear"]),
  summary: z.string(),
});
export type AssessOutput = z.infer<typeof assessSchema>;
