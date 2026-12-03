import { readdirSync, readFileSync } from "node:fs";
import { z } from "zod";
import { languageSchema, verdictSchema } from "@ez-factcheck/core";

const claimExpectation = z.object({
  /** Lower-case fragments that must ALL appear in a result claim's text or its quoted span. */
  match: z.array(z.string().min(1)).min(1),
  /** The ideal verdicts. */
  verdict: z.array(verdictSchema).min(1),
  /** Also acceptable (default: same as `verdict`). A decisive verdict outside this set is "confidently wrong". */
  acceptable: z.array(verdictSchema).optional(),
  /** No matching claim is fine (the model may file the sentence as opinion or skip it). */
  optional: z.boolean().optional(),
  /** Expected `refPeriod` of the matched claim: "present", "2023", "2020-2022", or null for none; an array lists acceptable values. */
  refPeriod: z.union([z.string(), z.null(), z.array(z.string().nullable())]).optional(),
});

const range = z.object({ min: z.number().optional(), max: z.number().optional() });

export const caseSchema = z.object({
  id: z.string().regex(/^[a-z0-9-]+$/),
  tags: z.array(z.string()).default([]),
  language: languageSchema,
  text: z.string().min(1),
  notes: z.string().optional(),
  expect: z.object({
    claims: z.array(claimExpectation).default([]),
    /** No claim in this text may get true, false or misleading. */
    noDecisiveClaims: z.boolean().optional(),
    opinions: range.optional(),
    /** Neutrality score (0 to 100). */
    neutrality: range.optional(),
  }),
});
export type EvalCase = z.infer<typeof caseSchema>;
export type ClaimExpectation = z.infer<typeof claimExpectation>;

/** Reads every `*.json` array in a directory, validates it and rejects duplicate ids. */
export function loadCases(dir: URL): EvalCase[] {
  const out: EvalCase[] = [];
  const ids = new Set<string>();
  for (const file of readdirSync(dir)
    .filter((f) => f.endsWith(".json"))
    .sort()) {
    const raw: unknown = JSON.parse(readFileSync(new URL(file, dir), "utf8"));
    const parsed = z.array(caseSchema).safeParse(raw);
    if (!parsed.success) throw new Error(`${file}: ${z.prettifyError(parsed.error)}`);
    for (const c of parsed.data) {
      if (ids.has(c.id)) throw new Error(`${file}: duplicate case id ${c.id}`);
      ids.add(c.id);
      out.push(c);
    }
  }
  return out;
}
