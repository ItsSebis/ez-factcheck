import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { parseArgs } from "node:util";
import {
  OpenAICompatibleProvider,
  PROVIDER_PRESETS,
  RunBudget,
  TavilyProvider,
  parseSourcePolicy,
  runCheck,
  type CheckEvent,
  type ModelsByRole,
  type LLMProvider,
  type Result,
  type SearchProvider,
} from "@ez-factcheck/core";
import { loadCases, type EvalCase } from "./cases.js";
import { scoreCase, summarize, type RunRecord } from "./score.js";

// Developer keys live in the git-ignored repo-root .env (never printed).
try {
  process.loadEnvFile(new URL("../../.env", import.meta.url));
} catch {
  // No .env: keys must come from the environment.
}

const { values: args } = parseArgs({
  args: process.argv.slice(2).filter((a) => a !== "--"),
  options: {
    provider: { type: "string", default: "openrouter" },
    models: { type: "string" },
    only: { type: "string" },
    tag: { type: "string" },
    repeat: { type: "string", default: "1" },
    cap: { type: "string", default: "5" },
    "case-max-usd": { type: "string", default: "0.25" },
    "max-tokens": { type: "string", default: "4000000" },
    concurrency: { type: "string", default: "3" },
    "delay-s": { type: "string", default: "0" },
    "snippets-only": { type: "boolean", default: false },
    "search-depth": { type: "string", default: "basic" },
    list: { type: "boolean", default: false },
    help: { type: "boolean", default: false },
  },
});

if (args.help) {
  console.log(`pnpm eval [options]
  --provider openrouter|gemini   endpoint to test (default openrouter)
  --models extract=A,verify=B,judge=C   override model ids
  --only a,b      run only cases whose id contains one of these
  --tag t         run only cases with this tag
  --repeat N      run each case N times (measures variance, e.g. neutrality)
  --cap USD       stop starting runs once this much was spent (default 5)
  --case-max-usd  budget per single run (default 0.25)
  --max-tokens N  total token cap, for providers that report no cost (default 4000000)
  --concurrency N cases in parallel (default 3)
  --delay-s N     wait N seconds before starting each run (for rate-limited free tiers)
  --snippets-only search snippets instead of full page text
  --search-depth basic|advanced   Tavily depth (advanced costs 2 credits per search)
  --list          list the selected cases and exit (no keys, no cost)`);
  process.exit(0);
}

const num = (name: string, v: string | undefined): number => {
  const n = Number(v);
  if (!Number.isFinite(n) || n <= 0) throw new Error(`--${name} must be a positive number`);
  return n;
};

const provider = args.provider;
if (provider !== "openrouter" && provider !== "gemini")
  throw new Error("--provider must be openrouter or gemini");
const preset = PROVIDER_PRESETS[provider];
const models: ModelsByRole = { ...preset.models };
if (args.models)
  for (const part of args.models.split(",")) {
    const [role, id] = part.split("=");
    if ((role !== "extract" && role !== "verify" && role !== "judge") || !id)
      throw new Error("--models must look like extract=A,verify=B,judge=C");
    models[role] = id;
  }

const searchDepth = args["search-depth"];
if (searchDepth !== "basic" && searchDepth !== "advanced")
  throw new Error("--search-depth must be basic or advanced");
const repeat = Math.round(num("repeat", args.repeat));
const capUsd = num("cap", args.cap);
const caseMaxUsd = num("case-max-usd", args["case-max-usd"]);
const maxTokens = num("max-tokens", args["max-tokens"]);
const concurrency = Math.round(num("concurrency", args.concurrency));
const delayMs = Number(args["delay-s"]) * 1000;
if (!Number.isFinite(delayMs) || delayMs < 0) throw new Error("--delay-s must be 0 or more");

let cases: EvalCase[] = loadCases(new URL("../golden/", import.meta.url));
if (args.only) {
  const parts = args.only.split(",").map((s) => s.trim());
  cases = cases.filter((c) => parts.some((p) => c.id.includes(p)));
}
if (args.tag) cases = cases.filter((c) => c.tags.includes(args.tag ?? ""));

if (args.list) {
  for (const c of cases) console.log(`${c.id.padEnd(40)} [${c.tags.join(",")}]`);
  console.log(`${cases.length} cases`);
  process.exit(0);
}
if (cases.length === 0) throw new Error("No cases selected.");

const env = process.env;
const llmKey = (provider === "openrouter" ? env.OPENROUTER_API_KEY : env.GEMINI_API_KEY) ?? "";
if (!llmKey || !env.TAVILY_API_KEY)
  throw new Error(
    `Missing keys: need ${provider === "openrouter" ? "OPENROUTER_API_KEY" : "GEMINI_API_KEY"} and TAVILY_API_KEY in .env`,
  );

const policy = parseSourcePolicy(
  readFileSync(new URL("../../config/sources.yaml", import.meta.url), "utf8"),
);
const llm = new OpenAICompatibleProvider({ ...preset.connection, apiKey: llmKey });
const search = new TavilyProvider({
  apiKey: env.TAVILY_API_KEY,
  ...(args["snippets-only"] ? { includeRawContent: false } : {}),
  searchDepth: searchDepth,
});

type RunOutput = RunRecord & {
  ms: number;
  costUsd: number;
  costReported: boolean;
  tokens: number;
  searches: number;
  searchCredits: number;
  verdicts: {
    text: string;
    verdict: string;
    confidence: string;
    sources: number;
    /** The templated explanation and the cited sources, to debug why a verdict was reached. */
    explanation: string;
    cited: { publisher: string; tier: number; stance: string; url: string; passage: string }[];
  }[];
  neutrality: number | null;
  rejected: { host: string; reason: string }[];
  warnings: string[];
  /** Every search issued, with its outcome (local debugging; results are git-ignored). */
  searchLog: { query: string; hits?: number; error?: string }[];
  /** LLM calls with step name and duration, to find slow or timed-out steps. */
  llmLog: { step: string; ms: number; error?: string }[];
};

let spentUsd = 0;
let spentTokens = 0;
let spentCredits = 0;

async function runOne(c: EvalCase, budgetUsd: number): Promise<RunOutput> {
  const budget = new RunBudget({ maxTokens: 250_000, maxSearches: 25, maxUsd: budgetUsd });
  const searchLog: RunOutput["searchLog"] = [];
  const llmLog: RunOutput["llmLog"] = [];
  const loggedSearch: SearchProvider = {
    id: search.id,
    async search(query, opts) {
      try {
        const res = await search.search(query, opts);
        searchLog.push({ query, hits: res.hits.length });
        return res;
      } catch (e) {
        searchLog.push({ query, error: e instanceof Error ? e.message : String(e) });
        throw e;
      }
    },
  };
  const loggedLlm: LLMProvider = {
    id: llm.id,
    supportsVision: llm.supportsVision,
    async generateStructured(a) {
      const t0 = Date.now();
      try {
        const res = await llm.generateStructured(a);
        llmLog.push({ step: a.schemaName ?? "?", ms: Date.now() - t0 });
        return res;
      } catch (e) {
        llmLog.push({
          step: a.schemaName ?? "?",
          ms: Date.now() - t0,
          error: e instanceof Error ? e.message : String(e),
        });
        throw e;
      }
    },
  };
  const started = Date.now();
  let result: Result | undefined;
  let error: string | undefined;
  let searchCredits = 0;
  const rejected: { host: string; reason: string }[] = [];
  const warnings: string[] = [];
  for await (const e of runCheck(
    { text: c.text },
    { llm: loggedLlm, search: loggedSearch, policy, models, budget },
  )) {
    const ev: CheckEvent = e;
    if (ev.type === "result") {
      result = ev.result;
      searchCredits = ev.stats.searchCredits;
    } else if (ev.type === "error") error = `${ev.error.kind}: ${ev.error.message}`;
    else if (ev.type === "claim_diagnostics") rejected.push(...ev.rejected);
    else if (ev.type === "warning") warnings.push(`${ev.kind}: ${ev.message}`);
  }
  const out: RunOutput = {
    caseId: c.id,
    ms: Date.now() - started,
    costUsd: budget.costUsd,
    costReported: budget.costReported,
    tokens: budget.tokensUsed,
    searches: budget.searchesUsed,
    searchCredits,
    verdicts: [],
    neutrality: null,
    rejected,
    warnings,
    searchLog,
    llmLog,
  };
  if (!result) return { ...out, error: error ?? "no result" };
  return {
    ...out,
    score: scoreCase(c, result),
    neutrality: result.grades.neutrality.score,
    verdicts: result.claims.map((cl) => ({
      text: cl.text,
      verdict: cl.verdict,
      confidence: cl.confidence,
      sources: cl.sources.length,
      explanation: cl.explanation,
      cited: cl.sources.map((x) => ({
        publisher: x.publisher,
        tier: x.tier,
        stance: x.stance,
        url: x.url,
        passage: x.passage,
      })),
    })),
  };
}

function line(r: RunOutput): string {
  const status = !r.score ? "ERROR" : r.score.pass ? (r.score.ideal ? "IDEAL" : "PASS ") : "FAIL ";
  const cost = r.costReported ? `$${r.costUsd.toFixed(3)}` : `${r.tokens}tok`;
  const got = r.verdicts.map((v) => v.verdict).join(",") || "-";
  let s = `${status} ${r.caseId.padEnd(40)} ${(r.ms / 1000).toFixed(0).padStart(4)}s ${cost.padStart(8)}  ${got}`;
  if (r.error) s += `\n        ${r.error}`;
  for (const i of r.score?.issues ?? []) s += `\n        - ${i}`;
  return s;
}

const queue = cases.flatMap((c) => Array.from({ length: repeat }, () => c));
const records: RunOutput[] = [];
const inflight = new Set<Promise<void>>();
let inflightCount = 0;
let skipped = 0;
const startedAt = Date.now();
console.log(
  `Eval: ${cases.length} cases x ${repeat}, ${provider} (${models.extract} / ${models.verify} / ${models.judge}), cap $${capUsd}`,
);

while (queue.length > 0) {
  const overCap = () => spentUsd + inflightCount * caseMaxUsd >= capUsd || spentTokens >= maxTokens;
  if (inflightCount >= concurrency || overCap()) {
    if (inflight.size === 0) {
      skipped = queue.length;
      break;
    }
    await Promise.race(inflight);
    continue;
  }
  const c = queue.shift();
  if (!c) break;
  inflightCount += 1;
  if (delayMs > 0 && records.length + inflightCount > 1)
    await new Promise((r) => setTimeout(r, delayMs));
  const p: Promise<void> = runOne(c, Math.min(caseMaxUsd, capUsd - spentUsd))
    .then((r) => {
      records.push(r);
      spentUsd += r.costUsd;
      spentTokens += r.tokens;
      spentCredits += r.searchCredits;
      console.log(line(r));
    })
    .catch((e: unknown) => {
      console.log(`ERROR ${c.id}: ${e instanceof Error ? e.message : String(e)}`);
    })
    .finally(() => {
      inflightCount -= 1;
      inflight.delete(p);
    });
  inflight.add(p);
}
await Promise.all(inflight);

const s = summarize(records);
const pct = (n: number, d: number) => (d === 0 ? "n/a" : `${((100 * n) / d).toFixed(0)}%`);
console.log(`
Summary (${provider})
  runs ${s.runs}  passed ${s.passed} (${pct(s.passed, s.runs)})  ideal ${s.ideal} (${pct(s.ideal, s.runs)})  errored ${s.failedRuns}${skipped ? `  NOT RUN (cap) ${skipped}` : ""}
  confidently wrong: ${s.decisiveWrong} of ${s.decisiveJudged} decisive verdicts (${(100 * s.confidentlyWrongRate).toFixed(1)}%)
  spent: $${spentUsd.toFixed(3)} of $${capUsd} (${spentTokens} tokens, ${spentCredits} search credits), ${((Date.now() - startedAt) / 1000).toFixed(0)}s`);
const sd = Object.entries(s.neutralityStdev);
if (sd.length) {
  console.log("  neutrality stdev per case:");
  for (const [id, v] of sd) console.log(`    ${id.padEnd(40)} ${v.toFixed(1)}`);
}

mkdirSync(new URL("../results/", import.meta.url), { recursive: true });
const stamp = new Date().toISOString().replace(/[:.]/g, "-");
const file = new URL(`../results/${stamp}-${provider}.json`, import.meta.url);
writeFileSync(
  file,
  JSON.stringify(
    { provider, models, repeat, capUsd, spentUsd, spentTokens, summary: s, records },
    null,
    2,
  ),
);
console.log(`  details: evals/results/${stamp}-${provider}.json`);
process.exitCode = s.decisiveWrong > 0 ? 1 : 0;
