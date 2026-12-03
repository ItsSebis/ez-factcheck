import { z } from "zod";

const bool = z
  .enum(["true", "false"])
  .default("false")
  .transform((v) => v === "true");

const envSchema = z.object({
  PORT: z.coerce.number().int().positive().default(8788),
  HOSTED_MODE: bool,
  MAX_INPUT_CHARS: z.coerce.number().int().positive().default(8000),
  MAX_CLAIMS: z.coerce.number().int().positive().default(15),
  MAX_TOKENS_PER_CHECK: z.coerce.number().int().positive().default(250_000),
  MAX_SEARCHES_PER_CHECK: z.coerce.number().int().positive().default(25),
});

export type Env = z.infer<typeof envSchema>;

/** Validate raw environment variables at the boundary. Throws with a readable message. */
export function parseEnv(raw: Record<string, string | undefined>): Env {
  const result = envSchema.safeParse(raw);
  if (!result.success) {
    throw new Error(`Invalid environment: ${z.prettifyError(result.error)}`);
  }
  return result.data;
}
