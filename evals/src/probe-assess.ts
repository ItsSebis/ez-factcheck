// Dev probe (M5b): assess real domains with the real model. Costs a few tenths of a cent each.
// Run: pnpm --filter @ez-factcheck/evals exec tsx src/probe-assess.ts dgb.de taxmaro.com
import { OpenAICompatibleProvider, PROVIDER_PRESETS, assessDomain } from "@ez-factcheck/core";
import { createNodeSafeFetch } from "../../apps/api/src/safe-fetch-node.js";

try {
  process.loadEnvFile(new URL("../../.env", import.meta.url));
} catch {
  // keys from the environment
}
const key = process.env["OPENROUTER_API_KEY"];
if (!key) throw new Error("No OPENROUTER_API_KEY in .env");
const preset = PROVIDER_PRESETS.openrouter;
const llm = new OpenAICompatibleProvider({ ...preset.connection, apiKey: key });
const safeFetch = createNodeSafeFetch();
for (const host of process.argv.slice(2)) {
  const t0 = Date.now();
  const a = await assessDomain({
    llm,
    model: preset.models.extract,
    host,
    exampleUrl: `https://${host}/`,
    fetch: safeFetch,
  });
  console.log(
    `\n== ${host} (${Date.now() - t0} ms, ${a.pagesRead} pages, ${a.droppedQuotes} quotes dropped)`,
  );
  console.log(`tier ${a.proposedTier} ${a.proposedRegion}; ${a.nature}\n${a.summary}`);
  for (const e of a.evidence) console.log(`  [${e.about}] "${e.quote.slice(0, 110)}" <${e.url}>`);
}
