import { Hono } from "hono";
import { streamSSE } from "hono/streaming";
import { z } from "zod";
import { buildProviders, readCredentials } from "./byok.js";
import {
  RunBudget,
  redactSecrets,
  runCheck,
  type CheckEvent,
  type SourcePolicy,
} from "@ez-factcheck/core";
import type { Env } from "./env.js";

export type FetchLike = (input: string | URL | Request, init?: RequestInit) => Promise<Response>;

const bodySchema = z.object({ text: z.string() });

/**
 * POST /api/check: runs the text pipeline and streams its events as Server-Sent Events.
 *
 * Keys come from request headers (BYOK, see byok.ts). They are used
 * for this one request, never stored, never logged, and never echoed (errors are redacted).
 */
export function checkRoute(
  env: Env,
  opts: { policy: SourcePolicy; fetch?: FetchLike | undefined },
): Hono {
  const app = new Hono();

  app.post("/check", async (c) => {
    const cred = readCredentials(c);
    if (!cred.ok) return c.json({ error: { kind: cred.kind, message: cred.message } }, cred.status);
    const { secrets, models } = cred.value;
    const fail = (status: 400 | 401 | 413, kind: string, message: string) =>
      c.json({ error: { kind, message: redactSecrets(message, secrets) } }, status);

    const json: unknown = await c.req.json().catch(() => undefined);
    const body = bodySchema.safeParse(json);
    if (!body.success) return fail(400, "bad_request", 'Body must be JSON: {"text": "..."}.');
    if (body.data.text.length > env.MAX_INPUT_CHARS * 2)
      return fail(
        413,
        "input_too_long",
        `The text is longer than ${env.MAX_INPUT_CHARS} characters.`,
      );

    const built = buildProviders(cred.value, opts.fetch);
    if (!built.ok) return fail(401, "invalid_key", built.message);
    const deps = {
      llm: built.llm,
      search: built.search,
      policy: opts.policy,
      models,
      budget: new RunBudget({
        maxTokens: env.MAX_TOKENS_PER_CHECK,
        maxSearches: env.MAX_SEARCHES_PER_CHECK,
      }),
    };

    return streamSSE(c, async (stream) => {
      let aborted = false;
      stream.onAbort(() => {
        aborted = true;
      });
      const send = (ev: CheckEvent) =>
        stream.writeSSE({
          event: ev.type,
          data: redactSecrets(JSON.stringify(ev), secrets),
        });
      for await (const ev of runCheck({ text: body.data.text }, deps, {
        maxInputChars: env.MAX_INPUT_CHARS,
        maxClaims: env.MAX_CLAIMS,
      })) {
        if (aborted) break;
        await send(ev);
      }
    });
  });

  return app;
}
