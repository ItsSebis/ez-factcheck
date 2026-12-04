import { z } from "zod";

const bool = z
  .enum(["true", "false"])
  .default("false")
  .transform((v) => v === "true");

const envSchema = z.object({
  /** Operator details for the Impressum and privacy page, as JSON (see config/legal.example.json). On Node, LEGAL_FILE (a path) is read into this at start. */
  LEGAL_JSON: z.string().default(""),

  /** Folder with the built web app. Set: the server serves it too (Docker). Empty: API only (development). */
  WEB_DIST_DIR: z.string().default(""),
  /** The source policy file. Empty: config/sources.yaml of the repository. In Docker you can mount your own. */
  SOURCES_FILE: z.string().default(""),
  /** Address to listen on. */
  HOST: z.string().default(""),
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
  /**
   * Source suggestions (M5b), off by default. When on, a check whose claims found no allow-listed page
   * does one extra open-web search to collect unlisted domains for review. They are never cited.
   */
  SUGGEST_SOURCES: bool,
  /**
   * SearXNG instances on private networks (localhost, 192.168.x.x). Off: a user's SearXNG address must be
   * public, because the server connects to it and an address chosen by a visitor must not reach your
   * network. Turn it on only for a server that only you can reach (your own home server).
   */
  SEARXNG_ALLOW_PRIVATE: bool,
  SUGGEST_MAX_ENTRIES: z.coerce.number().int().positive().default(200),
  /** A domain is assessed at most once per this many days. */
  SUGGEST_ASSESS_TTL_DAYS: z.coerce.number().int().positive().default(30),
  /** SQLite file for the suggestion queue (Node only). Empty: memory. */
  SUGGEST_DB_PATH: z.string().default(""),
  /** Bearer token for /api/admin. Empty: the admin routes do not exist (404). At least 16 characters. */
  ADMIN_TOKEN: z
    .string()
    .default("")
    .refine((t) => t === "" || t.length >= 16, "ADMIN_TOKEN must be at least 16 characters"),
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
