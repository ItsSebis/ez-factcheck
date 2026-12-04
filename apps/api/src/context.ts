import type { Context, MiddlewareHandler } from "hono";
import {
  MemoryClaimCache,
  MemoryStore,
  SuggestionQueue,
  type ClaimCache,
  type Store,
  type SafeFetchLike,
  type SourcePolicy,
} from "@ez-factcheck/core";
import { loadLegal, type Legal } from "./legal.js";
import { clientKey } from "./client-id.js";
import type { Env } from "./env.js";
import { ConcurrencyLimiter, TokenBucketLimiter } from "./rate-limit.js";
import { silentLogger, type Logger } from "./request-log.js";

export type FetchLike = (input: string | URL | Request, init?: RequestInit) => Promise<Response>;

export type AppOptions = {
  /** The parsed source list. Loaded by the entry point (Node: from disk; Workers: bundled). */
  policy: SourcePolicy;
  /** Injected in tests so no live provider is ever called. */
  fetch?: FetchLike;
  /** SSRF-safe connector for fetching pages (URL input). Node: createNodeSafeFetch(). */
  safeFetch?: SafeFetchLike;
  /**
   * Connector for a user's SearXNG instance (Node only). Public addresses only, unless the operator
   * set SEARXNG_ALLOW_PRIVATE and passes a connector without the address check.
   */
  searxngFetch?: SafeFetchLike;
  /** The runtime's view of the caller's address (Node: the socket). Used for rate limits only. */
  socketAddress?: (c: Context) => string | undefined;
  /** Structured logger; events carry no input text (see request-log.ts). Default: silent. */
  logger?: Logger;
  /** Injected in tests; default: in-memory, sized from the environment. */
  cache?: ClaimCache | undefined;
  /** Where share links live. Default: memory. */
  store?: Store;
  /** Where the source-suggestion queue lives. Default: memory. Kept apart from share links. */
  suggestStore?: Store;
};

/** Everything the routes share. Built once per app. */
export type AppContext = {
  env: Env;
  policy: SourcePolicy;
  fetch: FetchLike | undefined;
  safeFetch: SafeFetchLike | undefined;
  searxngFetch: SafeFetchLike | undefined;
  logger: Logger;
  cache: ClaimCache | undefined;
  store: Store;
  legal: Legal | undefined;
  suggestions: SuggestionQueue | undefined;
  adminLimiter: TokenBucketLimiter;
  shareLimiter: TokenBucketLimiter | undefined;
  checkLimiter: TokenBucketLimiter | undefined;
  testKeyLimiter: TokenBucketLimiter | undefined;
  concurrency: ConcurrencyLimiter;
  clientOf: (c: Context) => string;
};

export function buildContext(env: Env, opts: AppOptions): AppContext {
  // A public (hosted) instance spends the operator's money: half the allowance.
  const strict = env.HOSTED_MODE ? 2 : 1;
  const bucket = (perMin: number, burst: number) =>
    perMin === 0
      ? undefined
      : new TokenBucketLimiter({
          capacity: Math.max(1, Math.floor(burst / strict)),
          refillPerSec: perMin / strict / 60,
        });
  const cache =
    "cache" in opts
      ? opts.cache
      : env.CLAIM_CACHE_TTL_HOURS > 0
        ? new MemoryClaimCache({
            ttlMs: env.CLAIM_CACHE_TTL_HOURS * 3_600_000,
            maxEntries: env.CLAIM_CACHE_MAX_ENTRIES,
          })
        : undefined;
  return {
    env,
    policy: opts.policy,
    fetch: opts.fetch,
    safeFetch: opts.safeFetch,
    searxngFetch: opts.searxngFetch,
    logger: opts.logger ?? silentLogger,
    cache,
    store: opts.store ?? new MemoryStore({ maxEntries: env.SHARE_MAX_ENTRIES }),
    legal: loadLegal(env.LEGAL_JSON),
    suggestions: env.SUGGEST_SOURCES
      ? new SuggestionQueue(opts.suggestStore ?? new MemoryStore({ maxEntries: 10 }), {
          maxEntries: env.SUGGEST_MAX_ENTRIES,
        })
      : undefined,
    // Admin attempts, right or wrong: a token cannot be guessed by hammering the route.
    adminLimiter: new TokenBucketLimiter({ capacity: 10, refillPerSec: 5 / 60 }),
    shareLimiter: bucket(env.RATE_LIMIT_PER_MIN, env.RATE_LIMIT_BURST),
    checkLimiter: bucket(env.RATE_LIMIT_PER_MIN, env.RATE_LIMIT_BURST),
    // Key tests are cheap but still hit paid providers: twice the check allowance.
    testKeyLimiter: bucket(env.RATE_LIMIT_PER_MIN * 2, env.RATE_LIMIT_BURST * 2),
    concurrency: new ConcurrencyLimiter({
      perKey: env.MAX_CONCURRENT_PER_CLIENT,
      total: env.MAX_CONCURRENT_CHECKS,
    }),
    clientOf: (c) =>
      clientKey(c, {
        trustedProxyHops: env.TRUSTED_PROXY_HOPS,
        ...(opts.socketAddress ? { socketAddress: opts.socketAddress } : {}),
      }),
  };
}

/** What the caller did too often, by limiter name, for the message. */
const LIMITED_WHAT: Record<string, string> = {
  check: "Too many checks",
  "test-key": "Too many key tests",
  share: "Too many share requests",
};

/** Answer 429 with Retry-After when the caller used up its allowance. */
export function rateLimit(
  ctx: AppContext,
  limiter: TokenBucketLimiter | undefined,
  route: string,
): MiddlewareHandler {
  return async (c, next) => {
    if (limiter) {
      const t = limiter.take(ctx.clientOf(c));
      if (!t.ok) {
        ctx.logger.log({ event: "limited", route, scope: "rate" });
        c.header("retry-after", String(t.retryAfterSec));
        return c.json(
          {
            error: {
              kind: "too_many_requests",
              message: `${LIMITED_WHAT[route] ?? "Too many requests"}. Try again in ${t.retryAfterSec} seconds.`,
              retryAfterSec: t.retryAfterSec,
            },
          },
          429,
        );
      }
    }
    await next();
  };
}
