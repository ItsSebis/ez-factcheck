// Dev probe: the SearXNG adapter has only been tested against a scripted network. Point it at your
// instance (SEARXNG_URL in .env or the environment; the instance must have json enabled) and it makes
// TWO real searches, free of charge, and prints what the unit tests could only assume:
//   1. with the source list as site: terms: how many results, how many are on the list;
//   2. without them (open web): how much of the list shows up by itself;
// plus which upstream engines did not answer.
// Run: SEARXNG_URL=http://localhost:8080 pnpm --filter @ez-factcheck/evals exec tsx src/probe-searxng.ts ["query"]
// A private address needs SEARXNG_ALLOW_PRIVATE=true here too (same rule as on the server).
import { readFileSync } from "node:fs";
import {
  SearxngProvider,
  allowedDomains,
  filterHits,
  parseSourcePolicy,
  ProviderError,
} from "@ez-factcheck/core";

try {
  process.loadEnvFile(new URL("../../.env", import.meta.url));
} catch {
  // settings from the environment
}
const url = process.env["SEARXNG_URL"];
if (!url) throw new Error("Set SEARXNG_URL (the address of your SearXNG instance)");
const policy = parseSourcePolicy(
  readFileSync(new URL("../../config/sources.yaml", import.meta.url), "utf8"),
);
const query = process.argv[2] ?? "Arbeitslosenquote Deutschland 2023";
const sx = new SearxngProvider({
  baseUrl: url,
  apiKey: process.env["SEARXNG_KEY"],
  allowPrivate: process.env["SEARXNG_ALLOW_PRIVATE"] === "true",
});

for (const discovery of [false, true]) {
  try {
    const res = await sx.search(query, {
      allowedDomains: discovery ? [] : allowedDomains(policy, { maxTier: 2 }),
      max: 10,
      discovery,
    });
    const f = filterHits(policy, res.hits);
    console.log(
      `\n${discovery ? "open web" : "with site: terms"}: ${res.hits.length} results, ${f.allowed.length} on the list, ` +
        `${f.unlisted.length} unlisted, ${f.blocked} blocked` +
        (res.degraded ? `; engines not answering: ${res.degraded.join(", ")}` : ""),
    );
    for (const h of res.hits.slice(0, 6))
      console.log(`  ${new URL(h.url).host}  ${h.snippet.length} chars  ${h.publishedDate ?? "-"}`);
  } catch (e) {
    console.log(
      `\n${discovery ? "open web" : "with site: terms"}: failed: ${e instanceof ProviderError ? `${e.kind}: ${e.message}` : String(e)}`,
    );
  }
}
