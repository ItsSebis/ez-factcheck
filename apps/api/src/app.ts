import { Hono } from "hono";
import { APP_NAME, type Health } from "@ez-factcheck/core";
import type { Env } from "./env.js";
import { checkRoute } from "./check-route.js";
import { buildContext, type AppOptions } from "./context.js";
import { adminRoute } from "./admin-route.js";
import { shareRoute } from "./share-route.js";
import { testKeyRoute } from "./test-key-route.js";

export type { AppOptions, FetchLike } from "./context.js";

/** Runtime-agnostic app: uses only web-standard APIs so it runs on Workers and Node. */
export function createApp(env: Env, opts: AppOptions): Hono {
  const ctx = buildContext(env, opts);
  const app = new Hono();

  // Every API response: no sniffing, no framing, no referrer, never cached (results are per user).
  app.use("/api/*", async (c, next) => {
    const started = Date.now();
    await next();
    c.header("x-content-type-options", "nosniff");
    c.header("x-frame-options", "DENY");
    c.header("referrer-policy", "no-referrer");
    c.header("cache-control", "no-store");
    // The route pattern, never the raw path: nothing a caller typed ends up in a log line.
    ctx.logger.log({
      event: "request",
      route: c.req.routePath,
      status: c.res.status,
      ms: Date.now() - started,
    });
  });

  app.get("/api/health", (c) => {
    const body: Health = { ok: true, name: APP_NAME };
    return c.json(body);
  });

  app.get("/api/config", (c) =>
    c.json({
      hostedMode: env.HOSTED_MODE,
      maxInputChars: env.MAX_INPUT_CHARS,
      // Reading a page from a link needs the connect-time address check, which Workers cannot do.
      urlInput: ctx.safeFetch !== undefined,
      // A user's SearXNG instance needs the same connector; private addresses only if the operator allows them.
      searxng: {
        enabled: ctx.searxngFetch !== undefined,
        allowPrivate: ctx.searxngFetch !== undefined && env.SEARXNG_ALLOW_PRIVATE,
      },
      share: {
        enabled: env.SHARE_MAX_TTL_DAYS > 0,
        maxTtlDays: env.SHARE_MAX_TTL_DAYS,
        defaultTtlDays: Math.min(env.SHARE_DEFAULT_TTL_DAYS, env.SHARE_MAX_TTL_DAYS),
      },
    }),
  );

  // Operator details for the Impressum and privacy page: public text, supplied by the operator.
  app.get("/api/legal", (c) =>
    c.json(ctx.legal ? { configured: true, ...ctx.legal } : { configured: false }),
  );

  app.route("/api", checkRoute(ctx));
  app.route("/api", testKeyRoute(ctx));
  app.route("/api", shareRoute(ctx));
  app.route("/api", adminRoute(ctx));

  app.notFound((c) => c.json({ error: { kind: "not_found", message: "Not found." } }, 404));
  // A bug must not leak anything: log the error class only, answer with a fixed message.
  app.onError((e, c) => {
    ctx.logger.log({ event: "error", route: c.req.routePath, name: e.name.slice(0, 40) });
    return c.json({ error: { kind: "internal", message: "Unexpected error." } }, 500);
  });

  return app;
}
