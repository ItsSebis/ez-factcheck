// Dev probe (M5b): one real Tavily search without a domain filter, to check that the API accepts it
// and what comes back. Costs one search credit. Run: pnpm --filter @ez-factcheck/evals exec tsx src/probe-discovery.ts
import { readFileSync } from "node:fs";
import { RunBudget, TavilyProvider, discoverUnlisted, parseSourcePolicy } from "@ez-factcheck/core";

try {
  process.loadEnvFile(new URL("../../.env", import.meta.url));
} catch {
  // keys from the environment
}
const key = process.env["TAVILY_API_KEY"];
if (!key) throw new Error("No TAVILY_API_KEY in .env");
const policy = parseSourcePolicy(
  readFileSync(new URL("../../config/sources.yaml", import.meta.url), "utf8"),
);
const res = await discoverUnlisted({
  provider: new TavilyProvider({ apiKey: key }),
  policy,
  budget: new RunBudget({ maxTokens: 1000, maxSearches: 1 }),
  query: process.argv[2] ?? "Mindestlohn Deutschland 2026 Höhe",
});
console.log(`searches ${res.searches}, unlisted domains ${res.unlisted.length}`);
for (const u of res.unlisted) console.log(`  ${u.host}  ${u.url}  | ${u.title.slice(0, 70)}`);
