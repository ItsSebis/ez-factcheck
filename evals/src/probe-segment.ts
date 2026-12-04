// Dev probe: run the segmentation step (find claims and opinions, locate them in the text) on a text
// file with the real model, and show which statements could not be located and why. Costs a fraction
// of a cent. Run: pnpm --filter @ez-factcheck/evals exec tsx src/probe-segment.ts path/to/text.txt
import { readFileSync } from "node:fs";
import { OpenAICompatibleProvider, PROVIDER_PRESETS, segmentText } from "@ez-factcheck/core";

try {
  process.loadEnvFile(new URL("../../.env", import.meta.url));
} catch {
  // keys from the environment
}
const key = process.env["OPENROUTER_API_KEY"];
if (!key) throw new Error("No OPENROUTER_API_KEY in .env");
const file = process.argv[2];
if (!file) throw new Error("Usage: probe-segment.ts <text file>");
const text = readFileSync(file, "utf8").replace(/\r\n?/g, "\n").trim();
const preset = PROVIDER_PRESETS.openrouter;
const llm = new OpenAICompatibleProvider({ ...preset.connection, apiKey: key });
const seg = await segmentText({
  llm,
  model: preset.models.extract,
  text,
  maxClaims: 15,
  longTextEffort: "low",
});
console.log(
  `text ${text.length} chars: ${seg.claims.length} claims, ${seg.opinions.length} opinions, ` +
    `${seg.droppedUnlocated} not located, ${seg.droppedOverCap} over the cap, ${seg.failedChunks} failed pieces`,
);
for (const u of seg.unlocated) console.log(`  NOT LOCATED [${u.type}] ${JSON.stringify(u.quote)}`);

// With a second argument "opinions": also run the opinion analysis on what was found and show why it fails.
if (process.argv[3] === "opinions") {
  const { analyzeOpinions } = await import("../../packages/core/src/pipeline/analysis.js");
  try {
    const r = await analyzeOpinions({ llm, model: preset.models.verify, opinions: seg.opinions });
    console.log(
      `opinion analysis: ${r.byId.size} of ${seg.opinions.length} analysed, missing: ${r.missing.join(",")}`,
    );
  } catch (e) {
    console.log("opinion analysis failed:", e instanceof Error ? `${e.name}: ${e.message}` : e);
    if (e instanceof Error && e.cause) console.log("cause:", e.cause);
  }
}
