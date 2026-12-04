import { Hono, type Context } from "hono";
import {
  assessDomain,
  domainMatches,
  draftBlockEntry,
  draftSourceEntry,
  hashToken,
  redactSecrets,
  sameHash,
  type Suggestion,
} from "@ez-factcheck/core";
import { z } from "zod";
import { buildProviders, readCredentials, searxngSupport } from "./byok.js";
import type { AppContext } from "./context.js";

const HOST = /^[a-z0-9-]{1,63}(\.[a-z0-9-]{1,63})+$/;
const DAY_MS = 86_400_000;

const acceptBody = z.object({
  domain: z.string().optional(),
  pathPrefix: z.string().optional(),
  tier: z.number(),
  region: z.string(),
  rationale: z.string().max(1000),
  evidence: z.string().max(500),
});
const blockBody = z.object({
  domain: z.string().optional(),
  rationale: z.string().max(1000),
  evidence: z.string().max(500),
});

/**
 * Admin review of suggested sources (PLAN.md M5b). Off unless ADMIN_TOKEN is set: then every
 * /api/admin path answers 404 like any unknown route. With a token, a missing or wrong bearer
 * token is 401. Nothing here changes config/sources.yaml: accept and block only return a draft
 * entry for a maintainer to put into a pull request.
 */
export function adminRoute(ctx: AppContext): Hono {
  const { env } = ctx;
  const app = new Hono();
  const notFound = () => ({ error: { kind: "not_found", message: "Not found." } });

  app.use("/admin/*", async (c, next) => {
    if (!env.ADMIN_TOKEN) return c.json(notFound(), 404);
    // Counted before the token is looked at, so guessing is rate-limited too.
    const t = ctx.adminLimiter.take(ctx.clientOf(c));
    if (!t.ok) {
      c.header("retry-after", String(t.retryAfterSec));
      return c.json({ error: { kind: "too_many_requests", message: "Too many attempts." } }, 429);
    }
    const header = c.req.header("authorization") ?? "";
    const given = header.startsWith("Bearer ") ? header.slice(7).trim() : "";
    const ok = sameHash(await hashToken(given), await hashToken(env.ADMIN_TOKEN));
    if (!ok) {
      ctx.logger.log({ event: "suggest", action: "denied" });
      c.header("www-authenticate", "Bearer");
      return c.json({ error: { kind: "unauthorized", message: "Admin token required." } }, 401);
    }
    await next();
  });

  const queue = () => ctx.suggestions;
  const off = () => ({
    error: {
      kind: "suggestions_disabled",
      message: "Source suggestions are turned off (SUGGEST_SOURCES).",
    },
  });
  const hostOf = (c: Context) => {
    const h = (c.req.param("host") ?? "").toLowerCase();
    return HOST.test(h) ? h : undefined;
  };
  const readJson = async (c: Context): Promise<unknown> => {
    const raw = await c.req.text().catch(() => "");
    if (raw.length > 8192) return undefined;
    try {
      return JSON.parse(raw);
    } catch {
      return undefined;
    }
  };

  app.get("/admin/suggestions", async (c) => {
    const q = queue();
    if (!q) return c.json(off(), 409);
    return c.json({
      suggestions: await q.list(),
      policyVersion: ctx.policy.version,
    });
  });

  app.post("/admin/suggestions/:host/assess", async (c) => {
    const q = queue();
    if (!q) return c.json(off(), 409);
    const host = hostOf(c);
    const s = host ? await q.get(host) : undefined;
    if (!host || !s) return c.json(notFound(), 404);
    const ttl = env.SUGGEST_ASSESS_TTL_DAYS * DAY_MS;
    if (s.assessedAt && Date.now() - Date.parse(s.assessedAt) < ttl)
      return c.json({ suggestion: s, cached: true });
    if (!ctx.safeFetch)
      return c.json(
        { error: { kind: "bad_request", message: "No safe fetcher on this server." } },
        409,
      );
    // The reviewer's own key pays for the assessment (BYOK, like a check).
    const cred = readCredentials(c);
    if (!cred.ok) return c.json({ error: { kind: cred.kind, message: cred.message } }, cred.status);
    const built = buildProviders(cred.value, ctx.fetch, searxngSupport(ctx));
    if (!built.ok)
      return c.json({ error: { kind: built.kind, message: built.message } }, built.status);
    try {
      const assessment = await assessDomain({
        llm: built.llm,
        model: cred.value.models.extract,
        host,
        exampleUrl: s.exampleUrl,
        fetch: ctx.safeFetch,
      });
      await q.setAssessment(host, assessment);
      ctx.logger.log({ event: "suggest", action: "assess" });
      return c.json({ suggestion: await q.get(host), cached: false });
    } catch (e) {
      const message = redactSecrets(
        e instanceof Error ? e.message : "Assessment failed.",
        cred.value.secrets,
      );
      return c.json({ error: { kind: "assess_failed", message: message.slice(0, 300) } }, 502);
    }
  });

  const decideWith = (action: "accept" | "block") => async (c: Context) => {
    const q = queue();
    if (!q) return c.json(off(), 409);
    const host = hostOf(c);
    const s: Suggestion | undefined = host ? await q.get(host) : undefined;
    if (!host || !s) return c.json(notFound(), 404);
    const body = (action === "accept" ? acceptBody : blockBody).safeParse(await readJson(c));
    if (!body.success)
      return c.json({ error: { kind: "bad_request", message: "Missing or invalid fields." } }, 400);
    const domain = (body.data.domain ?? host).toLowerCase();
    // The entry may cover the suggested host or a parent of it, nothing else.
    if (!domainMatches(host, domain))
      return c.json(
        {
          error: {
            kind: "bad_request",
            message: "The domain must be the host or a parent of it.",
          },
        },
        400,
      );
    const draft =
      action === "accept"
        ? draftSourceEntry(ctx.policy, { ...body.data, domain })
        : draftBlockEntry(ctx.policy, { ...body.data, domain });
    if (!draft.ok) return c.json({ error: { kind: "invalid_entry", message: draft.error } }, 422);
    await q.decide(host, action === "accept" ? "accepted" : "blocked");
    ctx.logger.log({ event: "suggest", action });
    return c.json({ yaml: draft.yaml, section: action === "accept" ? "sources" : "blocklist" });
  };
  app.post("/admin/suggestions/:host/accept", decideWith("accept"));
  app.post("/admin/suggestions/:host/block", decideWith("block"));

  app.post("/admin/suggestions/:host/reject", async (c) => {
    const q = queue();
    if (!q) return c.json(off(), 409);
    const host = hostOf(c);
    if (!host || !(await q.decide(host, "rejected"))) return c.json(notFound(), 404);
    ctx.logger.log({ event: "suggest", action: "reject" });
    return c.json({ ok: true });
  });

  return app;
}
