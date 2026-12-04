import { AsyncLocalStorage } from "node:async_hooks";
import { parseSourcePolicy } from "@ez-factcheck/core";
import type { Hono } from "hono";
import { createApp } from "./app.js";
import { parseEnv } from "./env.js";
import { createKvStore, type KvNamespace } from "./kv-store.js";
import { createLogger } from "./request-log.js";
import { limitFetch } from "./limit-fetch.js";
import { isMissingFile, notFound } from "./static-fallback.js";
// Bundled as text by wrangler (see `rules` in wrangler.jsonc): there is no disk on Workers.
import sourcesYaml from "../../../config/sources.yaml";

/**
 * Cloudflare Workers entry (PLAN.md M6b). The same app as on Node, with: the source list bundled in,
 * share links on KV, the visitor's address from Cloudflare, and the static web app served by the
 * assets binding (the Worker runs for /api/* and for file-like paths, to give missing files a 404; see wrangler.jsonc).
 *
 * Differences to know about, also in docs/deploy-cloudflare.md:
 * - No URL input: the SSRF connector checks addresses at connect time, which Workers cannot do.
 * - Rate limits and the claim cache are per isolate (memory); use Cloudflare's own rate limiting.
 */
type WorkerEnv = Record<string, unknown> & {
  SHARE_KV?: KvNamespace;
  ASSETS?: { fetch(request: Request): Promise<Response> };
};

let app: Hono | undefined;

/**
 * Outgoing requests made so far by the incoming request being handled. Workers allow a fixed number
 * per invocation (50 on the Free plan, 1000 on Paid by default); one check makes about 100, so a long
 * text ran into the limit and some claims failed at random. Counting here lets the check stop with a
 * clear message and keep what it finished. Needs the `nodejs_als` compatibility flag.
 */
const requests = new AsyncLocalStorage<{ used: number; limit: number }>();
const DEFAULT_SUBREQUEST_LIMIT = 45;

function build(env: WorkerEnv): Hono {
  // Settings are plain strings (vars and secrets); bindings such as KV are objects and are skipped.
  const strings: Record<string, string> = {};
  for (const [k, v] of Object.entries(env)) if (typeof v === "string") strings[k] = v;
  const parsed = parseEnv(strings);
  const store = env.SHARE_KV ? createKvStore(env.SHARE_KV) : undefined;
  return createApp(parsed, {
    policy: parseSourcePolicy(sourcesYaml),
    logger: createLogger(),
    // At most 6 connections may be open at once on Workers; stay under it (see limit-fetch.ts).
    fetch: limitFetch(globalThis.fetch.bind(globalThis), 5, () => requests.getStore()),
    ...(store ? { store, suggestStore: store } : {}),
    // Cloudflare sets this header itself and overwrites a value sent by the visitor.
    socketAddress: (c) => c.req.header("cf-connecting-ip"),
  });
}

export default {
  async fetch(request: Request, env: WorkerEnv, ctx: unknown): Promise<Response> {
    const { pathname } = new URL(request.url);
    // Paths that look like files come here too (run_worker_first): a missing one must be a 404.
    if (env.ASSETS && !pathname.startsWith("/api/")) {
      const res = await env.ASSETS.fetch(request);
      return isMissingFile(pathname, res) ? notFound() : res;
    }
    const handler = (app ??= build(env));
    // WORKER_SUBREQUEST_LIMIT: set it to what your plan allows, less a margin for storage calls.
    const configured = Number(env["WORKER_SUBREQUEST_LIMIT"]);
    const limit =
      Number.isInteger(configured) && configured > 0 ? configured : DEFAULT_SUBREQUEST_LIMIT;
    return requests.run({ used: 0, limit }, () => handler.fetch(request, env, ctx as never));
  },
};
