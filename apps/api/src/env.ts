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
  /** Checks per minute and client (token bucket refill). 0 turns the limit off (development only). */
  RATE_LIMIT_PER_MIN: z.coerce.number().int().nonnegative().default(10),
  /** Short burst allowed before the refill rate applies. */
  RATE_LIMIT_BURST: z.coerce.number().int().positive().default(5),
  /** Checks running at the same time, per client and in total. */
  MAX_CONCURRENT_PER_CLIENT: z.coerce.number().int().positive().default(2),
  MAX_CONCURRENT_CHECKS: z.coerce.number().int().positive().default(10),
  /** Hard stop for one check (seconds). */
  CHECK_TIMEOUT_S: z.coerce.number().int().positive().default(300),
  /** Reverse proxies in front of the app whose X-Forwarded-For entries to trust. 0: use the socket address. */
  TRUSTED_PROXY_HOPS: z.coerce.number().int().nonnegative().default(0),
  /** Hours a checked claim's verdict is reused (0 = no cache). Stores verdicts and public sources only, never the text. */
  CLAIM_CACHE_TTL_HOURS: z.coerce.number().nonnegative().default(6),
  CLAIM_CACHE_MAX_ENTRIES: z.coerce.number().int().positive().default(500),
  /** Longest a share link lives, in days. 0 turns share links off. */
  SHARE_MAX_TTL_DAYS: z.coerce.number().int().nonnegative().default(30),
  /** Lifetime offered by default, in days. */
  SHARE_DEFAULT_TTL_DAYS: z.coerce.number().int().positive().default(7),
  SHARE_MAX_ENTRIES: z.coerce.number().int().positive().default(2000),
  /** SQLite file for share links (Node only). Empty: memory, lost on restart. */
  SHARE_DB_PATH: z.string().default(""),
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
