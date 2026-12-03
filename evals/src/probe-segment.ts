// Dev probe: run only the segment step on a page's text and show timing and size. Not part of the suite.
import {
  OpenAICompatibleProvider,
  PROVIDER_PRESETS,
  ingestUrl,
  segmentText,
} from "@ez-factcheck/core";
import { createNodeSafeFetch } from "../../apps/api/src/safe-fetch-node.js";

process.loadEnvFile(new URL("../../.env", import.meta.url));
const [url, model] = process.argv.slice(2);
if (!url) throw new Error("usage: probe-segment <url> [model]");
const preset = PROVIDER_PRESETS.openrouter;
const llm = new OpenAICompatibleProvider({
  ...preset.connection,
  apiKey: process.env["OPENROUTER_API_KEY"] ?? "",
  timeoutMs: 240_000,
});
const page = await ingestUrl({
  url,
  fetch: createNodeSafeFetch(),
  maxChars: Number(process.env["MAXCHARS"] ?? 8000),
});
if (!page.ok) throw new Error(page.problem);
console.log(`text ${page.text.length} chars, model ${model ?? preset.models.extract}`);
const t0 = Date.now();
try {
  const r = await segmentText({
    llm,
    model: model ?? preset.models.extract,
    text: page.text,
    maxClaims: 15,
    ...(process.env["EFFORT"] ? { longTextEffort: process.env["EFFORT"] as "low" } : {}),
  });
  console.log(
    `ok in ${((Date.now() - t0) / 1000).toFixed(1)} s: ${r.claims.length} claims, ${r.opinions.length} opinions, dropped ${r.droppedUnlocated}/${r.droppedOverCap}`,
  );
} catch (e) {
  console.log(
    `FAILED after ${((Date.now() - t0) / 1000).toFixed(1)} s: ${e instanceof Error ? e.message : String(e)}`,
  );
}
