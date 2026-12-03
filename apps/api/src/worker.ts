import { parseSourcePolicy } from "@ez-factcheck/core";
import type { Hono } from "hono";
import { createApp } from "./app.js";
import { parseEnv } from "./env.js";
import { createKvStore, type KvNamespace } from "./kv-store.js";
import { createLogger } from "./request-log.js";
// Bundled as text by wrangler (see `rules` in wrangler.jsonc): there is no disk on Workers.
import sourcesYaml from "../../../config/sources.yaml";

/**
 * Cloudflare Workers entry (PLAN.md M6b). The same app as on Node, with: the source list bundled in,
 * share links on KV, the visitor's address from Cloudflare, and the static web app served by the
 * assets binding (the Worker only runs for /api/*, see wrangler.jsonc).
 *
 * Differences to know about, also in docs/deploy-cloudflare.md:
 * - No URL input: the SSRF connector checks addresses at connect time, which Workers cannot do.
 * - Rate limits and the claim cache are per isolate (memory); use Cloudflare's own rate limiting.
 */
type WorkerEnv = Record<string, unknown> & { SHARE_KV?: KvNamespace };

let app: Hono | undefined;

function build(env: WorkerEnv): Hono {
  // Settings are plain strings (vars and secrets); bindings such as KV are objects and are skipped.
  const strings: Record<string, string> = {};
  for (const [k, v] of Object.entries(env)) if (typeof v === "string") strings[k] = v;
  const parsed = parseEnv(strings);
  const store = env.SHARE_KV ? createKvStore(env.SHARE_KV) : undefined;
  return createApp(parsed, {
    policy: parseSourcePolicy(sourcesYaml),
    logger: createLogger(),
    ...(store ? { store, suggestStore: store } : {}),
    // Cloudflare sets this header itself and overwrites a value sent by the visitor.
    socketAddress: (c) => c.req.header("cf-connecting-ip"),
  });
}

export default {
  fetch(request: Request, env: WorkerEnv, ctx: unknown): Response | Promise<Response> {
    app ??= build(env);
    return app.fetch(request, env, ctx as never);
  },
};
