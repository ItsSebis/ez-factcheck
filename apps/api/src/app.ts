import { Hono } from "hono";
import { APP_NAME, type Health } from "@ez-factcheck/core";
import type { Env } from "./env.js";

/** Runtime-agnostic app: uses only web-standard APIs so it runs on Workers and Node. */
export function createApp(env: Env): Hono {
  const app = new Hono();

  app.get("/api/health", (c) => {
    const body: Health = { ok: true, name: APP_NAME };
    return c.json(body);
  });

  app.get("/api/config", (c) =>
    c.json({ hostedMode: env.HOSTED_MODE, maxInputChars: env.MAX_INPUT_CHARS }),
  );

  return app;
}
