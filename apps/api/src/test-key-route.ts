import { Hono } from "hono";
import { z } from "zod";
import { ProviderError, redactSecrets, type ModelRole } from "@ez-factcheck/core";
import { buildProviders, readCredentials, searxngSupport } from "./byok.js";
import { rateLimit, type AppContext } from "./context.js";

type Probe = { ok: true } | { ok: false; kind: string; message: string };

/** What the settings page can show next to a working key. */
export type TestKeyResponse = {
  ok: boolean;
  llm: Record<string, Probe>;
  /** Absent when no search key was sent. */
  search?: Probe;
  /** Machine-readable warnings; the web app writes the text. */
  warnings: ("no_search_key" | "no_vision")[];
};

const pingSchema = z.object({ ok: z.boolean() });

/**
 * POST /api/test-key: the settings page's "Test key" button. Sends one tiny request per distinct
 * model (and one search if a search key is given) to show whether the key and models work before
 * a real check spends anything. Credentials come from headers, exactly as for /api/check; nothing
 * is stored or logged, and every message is redacted.
 */
export function testKeyRoute(ctx: AppContext): Hono {
  const app = new Hono();

  app.post("/test-key", rateLimit(ctx, ctx.testKeyLimiter, "test-key"), async (c) => {
    const cred = readCredentials(c);
    if (!cred.ok) return c.json({ error: { kind: cred.kind, message: cred.message } }, cred.status);
    const { secrets, models } = cred.value;
    const built = buildProviders(cred.value, ctx.fetch, searxngSupport(ctx));
    if (!built.ok)
      return c.json(
        { error: { kind: built.kind, message: redactSecrets(built.message, secrets) } },
        built.status,
      );

    const probeError = (e: unknown): Probe => ({
      ok: false,
      kind: e instanceof ProviderError ? e.kind : "internal",
      message: redactSecrets(
        e instanceof ProviderError ? e.message : "Unexpected error during the test.",
        secrets,
      ),
    });

    // One probe per distinct model, labelled by the roles that use it.
    const byModel = new Map<string, ModelRole[]>();
    for (const role of ["extract", "verify", "judge"] as const)
      byModel.set(models[role], [...(byModel.get(models[role]) ?? []), role]);
    const llmEntries = await Promise.all(
      [...byModel.entries()].map(async ([model, roles]): Promise<[string, Probe]> => {
        try {
          await built.llm.generateStructured({
            model,
            system: 'Reply with the JSON object {"ok": true}.',
            input: "ping",
            schema: pingSchema,
            schemaName: "ping",
            maxTokens: 200,
          });
          return [`${roles.join("+")}: ${model}`, { ok: true }];
        } catch (e) {
          return [`${roles.join("+")}: ${model}`, probeError(e)];
        }
      }),
    );
    const llm = Object.fromEntries(llmEntries);

    let search: Probe | undefined;
    if (built.search) {
      try {
        await built.search.search("Statistisches Bundesamt", {
          allowedDomains: ["destatis.de"],
          max: 1,
        });
        search = { ok: true };
      } catch (e) {
        search = probeError(e);
      }
    }

    const warnings: TestKeyResponse["warnings"] = [];
    if (!built.search) warnings.push("no_search_key");
    if (!built.llm.supportsVision) warnings.push("no_vision");
    const body: TestKeyResponse = {
      ok: Object.values(llm).every((p) => p.ok) && (search?.ok ?? true),
      llm,
      ...(search ? { search } : {}),
      warnings,
    };
    return c.json(body);
  });

  return app;
}
