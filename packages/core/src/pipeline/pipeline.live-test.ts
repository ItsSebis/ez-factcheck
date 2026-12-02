import { describe, expect, it } from "vitest";
import sourcesYaml from "../../../../config/sources.yaml?raw";
import { PROVIDER_PRESETS } from "../providers/model-presets.js";
import { RunBudget } from "../providers/budget.js";
import { OpenAICompatibleProvider } from "../providers/openai-compatible.js";
import { TavilyProvider } from "../providers/tavily.js";
import type { SearchProvider } from "../providers/types.js";
import { parseSourcePolicy } from "../sources.js";
import { runCheck, type CheckEvent } from "./run-check.js";

declare const process: { env: Record<string, string | undefined> };
const env = process.env;

const TEXT =
  "Die Arbeitslosenquote in Deutschland lag 2023 im Jahresdurchschnitt bei 5,7 Prozent. " +
  "Deutschland hat mehr als 100 Millionen Einwohner. " +
  "Viele Leute sagen, dass früher alles besser war. " +
  "Die aktuelle Regierung macht eine katastrophale Politik.";

describe.skipIf(!env.OPENROUTER_API_KEY || !env.TAVILY_API_KEY)("live: full pipeline", () => {
  it("checks a short German text end to end", async () => {
    const preset = PROVIDER_PRESETS.openrouter;
    const llm = new OpenAICompatibleProvider({
      ...preset.connection,
      apiKey: env.OPENROUTER_API_KEY ?? "",
    });
    // Snippet-only evidence (relevance-ranked by Tavily): no 500 KB raw pages.
    const tavily = new TavilyProvider({
      apiKey: env.TAVILY_API_KEY ?? "",
      includeRawContent: false,
    });
    // Log every query (local debugging only).
    const search: SearchProvider = {
      id: tavily.id,
      async search(query, opts) {
        try {
          const res = await tavily.search(query, opts);
          console.log(`[live] search ok ${JSON.stringify(query)} hits=${res.hits.length}`);
          return res;
        } catch (e) {
          console.log(
            `[live] search FAILED ${JSON.stringify(query)} ${e instanceof Error ? e.message : e}`,
          );
          throw e;
        }
      },
    };
    const budget = new RunBudget({ maxTokens: 60_000, maxSearches: 25, maxUsd: 0.25 });

    const started = Date.now();
    const events: CheckEvent[] = [];
    for await (const e of runCheck(
      { text: TEXT },
      { llm, search, policy: parseSourcePolicy(sourcesYaml), models: preset.models, budget },
    )) {
      events.push(e);
      if (e.type === "stage") console.log(`[live] stage ${e.stage} +${Date.now() - started}ms`);
      if (e.type === "claim_diagnostics")
        console.log(
          `[live] diag ${e.claimId} ${e.explanationKey} kept=${e.evidenceKept} rejected=${JSON.stringify(e.rejected)}`,
        );
      if (e.type === "warning") console.log(`[live] WARNING ${e.claimId} ${e.kind}: ${e.message}`);
      if (e.type === "error") console.log(`[live] ERROR ${JSON.stringify(e.error)}`);
    }
    const last = events.at(-1);
    if (last?.type !== "result") throw new Error(`no result: ${JSON.stringify(last)}`);
    const r = last.result;
    console.log("[live] summary:", r.summary);
    for (const c of r.claims)
      console.log(
        `[live] claim ${c.id} ${c.verdict}/${c.confidence}: ${c.text}\n         ${c.explanation}\n         sources: ${c.sources.map((s) => `T${s.tier} ${s.publisher} "${s.passage.slice(0, 90)}"`).join(" | ") || "-"}`,
      );
    for (const o of r.opinions)
      console.log(`[live] opinion ${o.id} ${o.kind}: ${o.text} -> ${o.underlyingAssumption}`);
    console.log("[live] grades:", JSON.stringify(r.grades));
    console.log("[live] limitations:", JSON.stringify(r.limitations));
    console.log(
      `[live] cost: ${JSON.stringify(r.meta.cost)} searches=${last.stats.searches} credits=${last.stats.searchCredits} time=${Date.now() - started}ms`,
    );
    const unlisted = events.find((e) => e.type === "unlisted_sources");
    if (unlisted?.type === "unlisted_sources")
      console.log("[live] unlisted:", unlisted.sources.map((s) => s.host).join(", "));

    // The one hard invariant, whatever the models say.
    for (const c of r.claims)
      if (c.verdict === "true" || c.verdict === "false" || c.verdict === "misleading")
        expect(c.sources.length).toBeGreaterThan(0);
    expect(r.claims.length).toBeGreaterThanOrEqual(2);
  });
});
