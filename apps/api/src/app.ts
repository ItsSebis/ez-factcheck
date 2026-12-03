import { Hono } from "hono";
import { APP_NAME, type Health, type SafeFetchLike, type SourcePolicy } from "@ez-factcheck/core";
import type { Env } from "./env.js";
import { checkRoute, type FetchLike } from "./check-route.js";
import { testKeyRoute } from "./test-key-route.js";

export type AppOptions = {
  /** The parsed source list. Loaded by the entry point (Node: from disk; Workers: bundled). */
  policy: SourcePolicy;
  /** Injected in tests so no live provider is ever called. */
  fetch?: FetchLike;
  /** SSRF-safe connector for fetching pages (URL input). Node: createNodeSafeFetch(). */
  safeFetch?: SafeFetchLike;
};

/** Runtime-agnostic app: uses only web-standard APIs so it runs on Workers and Node. */
export function createApp(env: Env, opts: AppOptions): Hono {
  const app = new Hono();

  app.get("/api/health", (c) => {
    const body: Health = { ok: true, name: APP_NAME };
    return c.json(body);
  });

  app.get("/api/config", (c) =>
    c.json({ hostedMode: env.HOSTED_MODE, maxInputChars: env.MAX_INPUT_CHARS }),
  );

  app.route("/api", checkRoute(env, opts));
  app.route("/api", testKeyRoute(opts));

  return app;
}
