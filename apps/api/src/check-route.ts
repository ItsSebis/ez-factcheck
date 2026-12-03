import { Hono } from "hono";
import { streamSSE } from "hono/streaming";
import { z } from "zod";
import {
  OpenAICompatibleProvider,
  PROVIDER_PRESETS,
  ProviderError,
  RunBudget,
  TavilyProvider,
  redactSecrets,
  runCheck,
  type CheckEvent,
  type SourcePolicy,
} from "@ez-factcheck/core";
import type { Env } from "./env.js";

export type FetchLike = (input: string | URL | Request, init?: RequestInit) => Promise<Response>;

const bodySchema = z.object({ text: z.string() });
const providerSchema = z.enum(["openrouter", "gemini"]);

/**
 * POST /api/check: runs the text pipeline and streams its events as Server-Sent Events.
 *
 * Keys come from request headers (BYOK): X-LLM-Provider, X-LLM-Key, X-Search-Key. They are used
 * for this one request, never stored, never logged, and never echoed (errors are redacted).
 * The full settings page and log-redaction tests are M2b.
 */
export function checkRoute(
  env: Env,
  opts: { policy: SourcePolicy; fetch?: FetchLike | undefined },
): Hono {
  const app = new Hono();

  app.post("/check", async (c) => {
    const llmKey = c.req.header("x-llm-key")?.trim() ?? "";
    const searchKey = c.req.header("x-search-key")?.trim() ?? "";
    const secrets = [llmKey, searchKey];
    const fail = (status: 400 | 401 | 413, kind: string, message: string) =>
      c.json({ error: { kind, message: redactSecrets(message, secrets) } }, status);

    const provider = providerSchema.safeParse(c.req.header("x-llm-provider")?.trim());
    if (!provider.success)
      return fail(400, "bad_request", "Header X-LLM-Provider must be openrouter or gemini.");
    if (!llmKey) return fail(401, "invalid_key", "Header X-LLM-Key is missing.");

    const json: unknown = await c.req.json().catch(() => undefined);
    const body = bodySchema.safeParse(json);
    if (!body.success) return fail(400, "bad_request", 'Body must be JSON: {"text": "..."}.');
    if (body.data.text.length > env.MAX_INPUT_CHARS * 2)
      return fail(
        413,
        "input_too_long",
        `The text is longer than ${env.MAX_INPUT_CHARS} characters.`,
      );

    let deps;
    try {
      const preset = PROVIDER_PRESETS[provider.data];
      const fetchOpt = opts.fetch ? { fetch: opts.fetch } : {};
      deps = {
        llm: new OpenAICompatibleProvider({ ...preset.connection, apiKey: llmKey, ...fetchOpt }),
        search: searchKey ? new TavilyProvider({ apiKey: searchKey, ...fetchOpt }) : undefined,
        policy: opts.policy,
        models: preset.models,
        budget: new RunBudget({
          maxTokens: env.MAX_TOKENS_PER_CHECK,
          maxSearches: env.MAX_SEARCHES_PER_CHECK,
        }),
      };
    } catch (e) {
      const msg = e instanceof ProviderError ? e.message : "Could not set up the providers.";
      return fail(401, "invalid_key", msg);
    }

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
