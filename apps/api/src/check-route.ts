import { Hono } from "hono";
import { streamSSE } from "hono/streaming";
import { z } from "zod";
import { buildProviders, readCredentials, searxngSupport } from "./byok.js";
import {
  RunBudget,
  redactSecrets,
  retryingLLM,
  retryingSearch,
  runCheckRequest,
  MAX_IMAGE_BYTES,
  type CheckRequest,
  type CheckEvent,
} from "@ez-factcheck/core";
import { rateLimit, type AppContext } from "./context.js";

/** Exactly one of text, url or image. */
const bodySchema = z.union([
  z.object({ text: z.string() }).strict(),
  z.object({ url: z.string().max(2048) }).strict(),
  z
    .object({ image: z.object({ dataBase64: z.string(), mimeType: z.string().optional() }) })
    .strict(),
]);
/** Base64 grows data by a third; allow the image plus JSON overhead. */
const MAX_BODY_BYTES = Math.ceil((MAX_IMAGE_BYTES * 4) / 3) + 4096;

/**
 * POST /api/check: runs the text pipeline and streams its events as Server-Sent Events.
 *
 * Keys come from request headers (BYOK, see byok.ts). They are used
 * for this one request, never stored, never logged, and never echoed (errors are redacted).
 */
export function checkRoute(ctx: AppContext): Hono {
  const { env } = ctx;
  const app = new Hono();

  app.post("/check", rateLimit(ctx, ctx.checkLimiter, "check"), async (c) => {
    const cred = readCredentials(c);
    if (!cred.ok) return c.json({ error: { kind: cred.kind, message: cred.message } }, cred.status);
    const { secrets, models } = cred.value;
    const fail = (status: 400 | 401 | 413, kind: string, message: string) =>
      c.json({ error: { kind, message: redactSecrets(message, secrets) } }, status);

    const declared = Number(c.req.header("content-length"));
    if (Number.isFinite(declared) && declared > MAX_BODY_BYTES)
      return fail(413, "input_too_long", "The request is too large.");
    const raw = await c.req.text().catch(() => "");
    if (raw.length > MAX_BODY_BYTES)
      return fail(413, "input_too_long", "The request is too large.");
    let json: unknown;
    try {
      json = JSON.parse(raw);
    } catch {
      json = undefined;
    }
    const body = bodySchema.safeParse(json);
    if (!body.success)
      return fail(400, "bad_request", 'Body must be JSON: {"text"}, {"url"} or {"image"}.');
    const data = body.data;
    const request: CheckRequest =
      "text" in data
        ? { kind: "text", text: data.text }
        : "url" in data
          ? { kind: "url", url: data.url }
          : {
              kind: "image",
              dataBase64: data.image.dataBase64,
              ...(data.image.mimeType ? { mimeType: data.image.mimeType } : {}),
            };
    if (request.kind === "text" && request.text.length > env.MAX_INPUT_CHARS * 2)
      return fail(
        413,
        "input_too_long",
        `The text is longer than ${env.MAX_INPUT_CHARS} characters.`,
      );

    const built = buildProviders(cred.value, ctx.fetch, searxngSupport(ctx));
    if (!built.ok) return fail(built.status, built.kind, built.message);

    // Checks running at once are capped per client and in total.
    const slot = ctx.concurrency.acquire(ctx.clientOf(c));
    if (!slot.ok) {
      ctx.logger.log({ event: "limited", route: "check", scope: slot.scope });
      c.header("retry-after", "10");
      return slot.scope === "client"
        ? c.json(
            { error: { kind: "too_many_requests", message: "A check of yours is still running." } },
            429,
          )
        : c.json(
            { error: { kind: "busy", message: "The server is busy. Try again shortly." } },
            503,
          );
    }

    const stop = new AbortController();
    const deps = {
      llm: retryingLLM(built.llm, { signal: stop.signal }),
      search: built.search ? retryingSearch(built.search, { signal: stop.signal }) : undefined,
      policy: ctx.policy,
      ...(ctx.safeFetch ? { fetch: ctx.safeFetch } : {}),
      ...(ctx.cache ? { cache: ctx.cache } : {}),
      ...(ctx.suggestions ? { discoverSources: true } : {}),
      models,
      budget: new RunBudget({
        maxTokens: env.MAX_TOKENS_PER_CHECK,
        maxSearches: env.MAX_SEARCHES_PER_CHECK,
      }),
    };

    const started = Date.now();
    return streamSSE(c, async (stream) => {
      let aborted = false;
      stream.onAbort(() => {
        aborted = true;
        stop.abort();
      });
      const send = (ev: CheckEvent) =>
        stream.writeSSE({
          event: ev.type,
          data: redactSecrets(JSON.stringify(ev), secrets),
        });
      let outcome: "result" | "error" | "aborted" = "aborted";
      let errorKind: string | undefined;
      let claims: number | undefined;
      // One deadline for the whole check: a stuck provider cannot hold a slot forever.
      const deadline = setTimeout(() => stop.abort(), env.CHECK_TIMEOUT_S * 1000);
      const timedOut = new Promise<"timeout">((r) =>
        stop.signal.addEventListener("abort", () => r("timeout")),
      );
      try {
        const events = runCheckRequest(request, deps, {
          maxInputChars: env.MAX_INPUT_CHARS,
          maxClaims: env.MAX_CLAIMS,
        })[Symbol.asyncIterator]();
        for (;;) {
          const next = await Promise.race([events.next(), timedOut]);
          if (next === "timeout") {
            void events.return?.(undefined);
            if (!aborted) {
              outcome = "error";
              errorKind = "timeout";
              await send({
                type: "error",
                error: { kind: "timeout", message: "The check took too long and was stopped." },
              });
            }
            break;
          }
          if (next.done || aborted) break;
          const ev = next.value;
          if (ev.type === "claims_found") claims = ev.claims;
          if (ev.type === "unlisted_sources" && ctx.suggestions) {
            // Domain, page address and title of public search hits: no text of the check.
            void ctx.suggestions.record(ctx.policy, ev.sources).catch(() => undefined);
          }
          if (ev.type === "result") outcome = "result";
          if (ev.type === "error") {
            outcome = "error";
            errorKind = ev.error.problem ?? ev.error.kind;
          }
          await send(ev);
        }
      } finally {
        clearTimeout(deadline);
        slot.release();
        ctx.logger.log({
          event: "check",
          input: request.kind,
          outcome,
          ...(errorKind ? { errorKind } : {}),
          ...(claims !== undefined ? { claims } : {}),
          searches: deps.budget.searchesUsed,
          tokens: deps.budget.tokensUsed,
          ...(deps.budget.costReported ? { usd: deps.budget.costUsd } : {}),
          ms: Date.now() - started,
        });
      }
    });
  });

  return app;
}
