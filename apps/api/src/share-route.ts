import { Hono } from "hono";
import {
  SHARE_ID_PATTERN,
  hashToken,
  newDeleteToken,
  newShareId,
  parseSharedResult,
  sameHash,
  type ShareRecord,
} from "@ez-factcheck/core";
import { z } from "zod";
import { rateLimit, type AppContext } from "./context.js";

/** A result with 15 claims and sources is about 40 KB. */
const MAX_BODY_BYTES = 256 * 1024;
const DAY_MS = 86_400_000;
const bodySchema = z.object({
  result: z.unknown(),
  ttlDays: z.number().int().positive().optional(),
});

/**
 * Share links (PLAN.md M5). The store keeps the result JSON, its expiry and the hash of a delete
 * token. No keys, no request headers, no client address. The link id is 128 random bits, so
 * possession of the link is the access control; ids are never listed.
 */
export function shareRoute(ctx: AppContext): Hono {
  const { env, store } = ctx;
  const app = new Hono();
  const off = () =>
    ({ error: { kind: "share_disabled", message: "Share links are turned off here." } }) as const;

  app.post("/share", rateLimit(ctx, ctx.shareLimiter, "share"), async (c) => {
    if (env.SHARE_MAX_TTL_DAYS === 0) return c.json(off(), 404);
    const declared = Number(c.req.header("content-length"));
    const bad = (status: 400 | 413, kind: string, message: string) =>
      c.json({ error: { kind, message } }, status);
    if (Number.isFinite(declared) && declared > MAX_BODY_BYTES)
      return bad(413, "input_too_long", "The result is too large to share.");
    const raw = await c.req.text().catch(() => "");
    if (raw.length > MAX_BODY_BYTES)
      return bad(413, "input_too_long", "The result is too large to share.");
    let json: unknown;
    try {
      json = JSON.parse(raw);
    } catch {
      json = undefined;
    }
    const body = bodySchema.safeParse(json);
    if (!body.success) return bad(400, "bad_request", 'Body must be JSON: {"result", "ttlDays"}.');
    const result = parseSharedResult(body.data.result);
    if (!result) return bad(400, "bad_request", "That is not a valid result.");

    const days = Math.min(
      body.data.ttlDays ?? Math.min(env.SHARE_DEFAULT_TTL_DAYS, env.SHARE_MAX_TTL_DAYS),
      env.SHARE_MAX_TTL_DAYS,
    );
    const now = Date.now();
    const id = newShareId();
    const token = newDeleteToken();
    const record: ShareRecord = {
      result,
      createdAt: new Date(now).toISOString(),
      expiresAt: new Date(now + days * DAY_MS).toISOString(),
      deleteTokenHash: await hashToken(token),
    };
    await store.put(id, JSON.stringify(record), days * DAY_MS);
    ctx.logger.log({ event: "share", action: "create" });
    return c.json({ id, expiresAt: record.expiresAt, deleteToken: token }, 201);
  });

  const load = async (id: string): Promise<ShareRecord | undefined> => {
    if (!SHARE_ID_PATTERN.test(id)) return undefined;
    const raw = await store.get(id);
    if (raw === undefined) return undefined;
    try {
      const rec = JSON.parse(raw) as ShareRecord;
      // Parsed again on the way out: a damaged or tampered entry is a 404, never a rendering risk.
      const result = parseSharedResult(rec.result);
      if (!result || Date.parse(rec.expiresAt) <= Date.now()) return undefined;
      return { ...rec, result };
    } catch {
      return undefined;
    }
  };
  const gone = () => ({
    error: { kind: "not_found", message: "This link does not exist or has expired." },
  });

  app.get("/share/:id", async (c) => {
    const rec = await load(c.req.param("id"));
    if (!rec) return c.json(gone(), 404);
    // Results are public to whoever has the link, but search engines should not index them.
    c.header("x-robots-tag", "noindex, nofollow");
    return c.json({ result: rec.result, createdAt: rec.createdAt, expiresAt: rec.expiresAt });
  });

  app.delete("/share/:id", rateLimit(ctx, ctx.shareLimiter, "share"), async (c) => {
    const id = c.req.param("id");
    const rec = await load(id);
    const token = c.req.header("x-delete-token") ?? "";
    if (!rec) return c.json(gone(), 404);
    if (!sameHash(await hashToken(token), rec.deleteTokenHash))
      return c.json({ error: { kind: "forbidden", message: "Wrong delete token." } }, 403);
    await store.delete(id);
    ctx.logger.log({ event: "share", action: "delete" });
    return c.json({ ok: true });
  });

  return app;
}
