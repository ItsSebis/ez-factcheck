// Quick manual probe: fetch URLs with the real SSRF-safe connector and show what extraction finds.
import { ingestUrl } from "@ez-factcheck/core";
import { createNodeSafeFetch } from "../../apps/api/src/safe-fetch-node.js";

const urls = process.argv.slice(2);
const fetch = createNodeSafeFetch();
for (const url of urls) {
  const r = await ingestUrl({ url, fetch, maxChars: 8000 });
  if (r.ok)
    console.log(
      `OK   ${url}\n     ${r.source.publisher} | ${r.source.title?.slice(0, 70)} | ${r.source.date ?? "-"} | ${r.text.length} chars | ${r.source.notes.join(",")}\n     ${r.text.slice(0, 160).replace(/\n+/g, " / ")}`,
    );
  else console.log(`FAIL ${url} -> ${r.problem}`);
}
