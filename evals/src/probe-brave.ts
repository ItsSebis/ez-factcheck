// Dev probe: the Brave Search adapter has only been tested against a scripted network. With a real
// key (BRAVE_API_KEY in .env; Brave needs a credit card even for its free credit) this makes TWO
// real requests, about $0.01, and prints what the unit tests could only assume:
//   1. does `<query> site:a OR site:b ...` really restrict results to the listed domains,
//      and how many of the hits survive the source policy;
//   2. does extra_snippets work on your plan (and how long are the excerpts).
// Run: pnpm --filter @ez-factcheck/evals exec tsx src/probe-brave.ts ["query"]
import { readFileSync } from "node:fs";
import { BraveProvider, allowedDomains, filterHits, parseSourcePolicy } from "@ez-factcheck/core";

try {
  process.loadEnvFile(new URL("../../.env", import.meta.url));
} catch {
  // keys from the environment
}
const key = process.env["BRAVE_API_KEY"];
if (!key) throw new Error("No BRAVE_API_KEY in .env");
const policy = parseSourcePolicy(
  readFileSync(new URL("../../config/sources.yaml", import.meta.url), "utf8"),
);
const query = process.argv[2] ?? "Arbeitslosenquote Deutschland 2023";
const domains = allowedDomains(policy, { maxTier: 2 });

for (const extraSnippets of [true, false]) {
  const brave = new BraveProvider({ apiKey: key, extraSnippets });
  const res = await brave.search(query, { allowedDomains: domains, max: 10, region: "de" });
  const f = filterHits(policy, res.hits);
  console.log(
    `\nextra_snippets ${extraSnippets}: ${res.hits.length} hits, ${f.allowed.length} listed, ` +
      `${f.unlisted.length} unlisted, ${f.blocked} blocked`,
  );
  for (const h of res.hits.slice(0, 6))
    console.log(`  ${new URL(h.url).host}  ${h.snippet.length} chars  ${h.publishedDate ?? "-"}`);
}
