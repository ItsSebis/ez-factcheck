import { z } from "zod";

/**
 * Operator details for the Impressum and the privacy policy (German law requires them on a public
 * site). They are not part of the repository: each operator supplies their own, as JSON in
 * LEGAL_JSON or in the file LEGAL_FILE. Everything is public text; nothing secret belongs here.
 */
const line = z.string().trim().min(1).max(200);
export const legalSchema = z.object({
  /** Person or organisation running the instance (Impressum, controller under GDPR). */
  operatorName: line,
  street: line,
  postalCode: line,
  city: line,
  country: line.default("Deutschland"),
  email: z.email().max(200),
  /** Optional: an electronic contact is enough under § 5 DDG if it allows fast contact. */
  phone: line.optional(),
  /** Responsible for the content under § 18 (2) MStV, if different from the operator. */
  responsiblePerson: line.optional(),
  vatId: line.optional(),
  /** Where it runs, in one line: "own server in Germany", "Cloudflare, Inc. (Workers)" ... */
  hosting: line,
  /** Contact for data-protection requests, if different from `email`. */
  privacyEmail: z.email().max(200).optional(),
});
export type Legal = z.infer<typeof legalSchema>;

/** Parse the operator details. Returns undefined when none are given; throws on invalid or unfilled ones. */
export function loadLegal(raw: string): Legal | undefined {
  if (!raw.trim()) return undefined;
  let json: unknown;
  try {
    json = JSON.parse(raw);
  } catch {
    throw new Error("Legal details (LEGAL_JSON or LEGAL_FILE) are not valid JSON.");
  }
  if (json && typeof json === "object") {
    // Empty optional fields may be left as "" in the file.
    json = Object.fromEntries(Object.entries(json).filter(([, v]) => v !== ""));
    for (const v of Object.values(json as Record<string, unknown>))
      if (typeof v === "string" && /^REPLACE/i.test(v))
        throw new Error("Legal details still contain REPLACE placeholders: fill in your own.");
  }
  const parsed = legalSchema.safeParse(json);
  if (!parsed.success) throw new Error(`Invalid legal details: ${z.prettifyError(parsed.error)}`);
  return parsed.data;
}
