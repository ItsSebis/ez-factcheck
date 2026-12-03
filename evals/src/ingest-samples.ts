// Live check of M3 input handling: real pages through the SSRF-safe connector, synthetic screenshots
// through the vision model. Run: pnpm --filter @ez-factcheck/evals ingest-samples [--provider gemini]
// Add --check to also run the full pipeline on the ingested text (costs more).
import { readFileSync } from "node:fs";
import { parseArgs } from "node:util";
import {
  OpenAICompatibleProvider,
  PROVIDER_PRESETS,
  RunBudget,
  TavilyProvider,
  ingestImage,
  ingestUrl,
  parseSourcePolicy,
  runCheckRequest,
  validateImage,
  withBudget,
  type CheckEvent,
} from "@ez-factcheck/core";
import { createNodeSafeFetch } from "../../apps/api/src/safe-fetch-node.js";

try {
  process.loadEnvFile(new URL("../../.env", import.meta.url));
} catch {
  // keys from the environment
}
const { values: args } = parseArgs({
  args: process.argv.slice(2).filter((a) => a !== "--"),
  options: {
    provider: { type: "string", default: "openrouter" },
    check: { type: "boolean", default: false },
    only: { type: "string" },
    "delay-s": { type: "string", default: "0" },
  },
});
const providerName = args.provider === "gemini" ? "gemini" : "openrouter";
const preset = PROVIDER_PRESETS[providerName];
const apiKey =
  process.env[providerName === "gemini" ? "GEMINI_API_KEY" : "OPENROUTER_API_KEY"] ?? "";
if (!apiKey) throw new Error("No key for this provider in .env");
const llm = new OpenAICompatibleProvider({ ...preset.connection, apiKey });
const budget = new RunBudget({ maxTokens: 2_000_000, maxSearches: 100 });
const tracked = withBudget(llm, budget);
const safeFetch = createNodeSafeFetch();
const policy = parseSourcePolicy(
  readFileSync(new URL("../../config/sources.yaml", import.meta.url), "utf8"),
);
const tavilyKey = process.env["TAVILY_API_KEY"];

type Samples = {
  urls: {
    id: string;
    url: string;
    expect: { ok?: boolean; problem?: string[]; mustContain?: string[]; publisher?: string };
  }[];
  images: {
    id: string;
    file: string;
    expect: { readable: boolean; mustContain?: string[]; author?: string };
  }[];
};
const samples = JSON.parse(
  readFileSync(new URL("../samples/samples.json", import.meta.url), "utf8"),
) as Samples;
const only = args.only?.split(",");
const wanted = (id: string) => !only || only.some((o) => id.includes(o));
const sleep = (s: number) => new Promise((r) => setTimeout(r, s * 1000));

let pass = 0;
let fail = 0;
const report = (id: string, ok: boolean, detail: string) => {
  if (ok) pass++;
  else fail++;
  console.log(`${ok ? "PASS" : "FAIL"}  ${id}  ${detail}`);
};

async function fullCheck(req: Parameters<typeof runCheckRequest>[0]): Promise<string> {
  const deps = {
    llm,
    search: tavilyKey ? new TavilyProvider({ apiKey: tavilyKey }) : undefined,
    policy,
    models: preset.models,
    budget: new RunBudget({ maxTokens: 400_000, maxSearches: 10 }),
    fetch: safeFetch,
  };
  let last: CheckEvent | undefined;
  for await (const e of runCheckRequest(req, deps)) last = e;
  if (last?.type !== "result") return `no result (${JSON.stringify(last)})`;
  const r = last.result;
  const usd = (r.meta.cost?.estimatedUsd ?? 0).toFixed(4);
  return `claims: ${r.claims.map((c) => c.verdict).join(", ") || "-"}; opinions: ${r.opinions.length}; cost $${usd}`;
}

console.log(`provider ${providerName}, vision model ${preset.models.extract}\n--- URLs`);
for (const s of samples.urls.filter((u) => wanted(u.id))) {
  const got = await ingestUrl({ url: s.url, fetch: safeFetch, maxChars: 8000 });
  if (s.expect.ok) {
    const text = got.ok ? got.text : "";
    const missing = (s.expect.mustContain ?? []).filter((m) => !text.includes(m));
    const pubOk = !s.expect.publisher || (got.ok && got.source.publisher === s.expect.publisher);
    const ok = got.ok && missing.length === 0 && pubOk;
    let extra = "";
    if (ok && args.check) extra = ` | check: ${await fullCheck({ kind: "url", url: s.url })}`;
    const detail = got.ok
      ? `${got.text.length} chars, ${got.source.publisher}, notes [${got.source.notes}]` +
        (missing.length ? `, missing ${JSON.stringify(missing)}` : "") +
        (pubOk ? "" : `, publisher ${got.source.publisher}`) +
        extra
      : `problem ${got.problem}`;
    report(s.id, ok, detail);
  } else {
    const ok = !got.ok && (s.expect.problem ?? []).includes(got.problem);
    report(s.id, ok, got.ok ? "was fetched but should have failed" : `problem ${got.problem}`);
  }
}

console.log("--- screenshots");
for (const s of samples.images.filter((i) => wanted(i.id))) {
  if (Number(args["delay-s"]) > 0) await sleep(Number(args["delay-s"]));
  const file = new URL(`../samples/screenshots/${s.file}`, import.meta.url);
  const b64 = readFileSync(file).toString("base64");
  const v = validateImage({ dataBase64: b64 });
  if (!v.ok) {
    report(s.id, false, `invalid ${v.problem}`);
    continue;
  }
  try {
    const got = await ingestImage({
      llm: tracked,
      model: preset.models.extract,
      image: v.image,
      maxChars: 8000,
    });
    if (!s.expect.readable) {
      const ok = !got.ok && got.problem === "image_unreadable";
      report(
        s.id,
        ok,
        got.ok ? `unexpected text: ${got.text.slice(0, 80)}` : `problem ${got.problem}`,
      );
      continue;
    }
    if (!got.ok) {
      report(s.id, false, `problem ${got.problem}`);
      continue;
    }
    const norm = (t: string) => t.replace(/\s+/g, " ");
    const missing = (s.expect.mustContain ?? []).filter((m) => !norm(got.text).includes(m));
    const authorOk = !s.expect.author || (got.source.author ?? "").includes(s.expect.author);
    let extra = "";
    if (missing.length === 0 && authorOk && args.check)
      extra = ` | check: ${await fullCheck({ kind: "image", dataBase64: b64 })}`;
    const detail =
      `author ${got.source.author ?? "-"}, platform ${got.source.platform ?? "-"}, ` +
      `date ${got.source.date ?? "-"}, notes [${got.source.notes}]` +
      (missing.length ? `, missing ${JSON.stringify(missing)}` : "") +
      extra +
      `\n        text: ${got.text.replace(/\n+/g, " / ").slice(0, 200)}`;
    report(s.id, missing.length === 0 && authorOk, detail);
  } catch (e) {
    report(s.id, false, `error ${e instanceof Error ? e.message : String(e)}`);
  }
}
console.log(
  `\n${pass} passed, ${fail} failed; vision/LLM tokens ${budget.tokensUsed}, cost $${budget.costUsd.toFixed(4)}`,
);
process.exit(fail === 0 ? 0 : 1);
