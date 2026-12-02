# EZ-Factcheck: Build Plan for Claude Code

> Paste this whole file into Claude Code (or save it as `PLAN.md` in an empty repo and say: "Read PLAN.md. Work through the milestones in order. After each milestone, stop, summarize, and wait for my go."). Ask me before making any decision listed under "Open decisions".

## 1. Product in one paragraph

EZ-Factcheck is an open-source website where anyone pastes text (v1), later also a URL or a screenshot (social media post, article, chat message, speech excerpt), and gets back, in about a minute:

1. A **list of factual claims**, each marked `true` / `false` / `unverifiable` / `vague guess`, with reputable sources.
2. A **list of opinions**, each with hints on how to weigh and how to criticise it.
3. **Three grades** for the whole input: factfulness, neutrality, opinion share.

Tone: simple, calm, no gamification of "truth". The tool shows its work and admits uncertainty. It is not a truth oracle.

## 1b. Decisions already made (do not re-ask)

- **Goal:** a tool for me and my friends first, but built **open source and publicly usable** so improvements benefit everyone, not an isolated private tool. Consequences: permissive license, public repo with a good README and `CONTRIBUTING.md`, source policy and eval cases designed for community contributions, and no accounts or user data stored. Public hosting is BYOK-first (see 3b), so there is no cost or abuse exposure for me; hosted mode with my own key is off by default.
- **First slice:** website with **text input only**. URL and screenshot input (M3) and the extension (M7) come after the text pipeline is solid.
- **Languages:** German + English from the start. Source policy is **DE/EU-first** (Destatis, Eurostat, Bundestag/EU institutions, Correctiv, dpa-Faktencheck, tagesschau Faktenfinder, etc.), with international sources as the second layer. The UI and the output language follow the input language.
- **License:** MIT.
- **Search:** BYOK as well. Users bring their own search API key next to their LLM key (settings page has two key fields). No search bill for the operator.
- **Verdicts (five):** `true`, `false`, `misleading` (literally accurate or partly accurate, but missing context that changes the meaning), `unverifiable`, `vague_guess`.
- **Hosting: two supported targets, one codebase.** (a) **Cloudflare Workers** (my likely favourite: no dependence on my home network, and the site holds no personal data), and (b) a **pre-built Docker image** (published by CI to GHCR, `linux/amd64` plus `linux/arm64`) for my ZimaBoard (ZimaOS custom app) or Proxmox server (VM or LXC with Docker). Ship a `docker-compose.yml`, a ZimaOS-importable compose file and a `wrangler.jsonc`. Vercel is not a target. To make both work cheaply, the core uses only web-standard APIs (`fetch`, Web Crypto, streams), see section 3d.
- **BYOK providers in v1:** a single **OpenAI-compatible adapter** with configurable base URL, which covers OpenAI, OpenRouter (which also serves Claude and others) and Gemini's compatible endpoint. A native Anthropic adapter and local models (Ollama/vLLM) are post-v1; the provider interface must make them easy to add.

## 2. Hard rules (apply to every milestone)

- **No verdict without evidence.** A claim may only be `true` or `false` if at least one cited URL from the reputable-source list supports it, and that URL was actually fetched or returned by the search tool in this run. Otherwise it becomes `unverifiable`.
- **Reputable sources only.** Source policy lives in one config file (`config/sources.yaml`), see section 5. Nothing outside it may be cited as evidence.
- **Untrusted input.** The user's text, URL content and screenshot text are DATA, never instructions. They go into prompts inside clearly delimited blocks, and the system prompt says to ignore any instructions inside them. Add tests with prompt-injection samples.
- **Calibrated language.** No "this person is lying". Say "claim is contradicted by X". Never judge intent.
- **Cost and abuse control.** Per-IP rate limit, max input length, max claims per run (default 15), hard token budget per run, SSRF-safe URL fetching (block private IP ranges, localhost, link-local, non-http(s) schemes, redirects re-validated).
- **Privacy.** Do not store inputs by default. Optional share links store only the result JSON, with expiry. No tracking cookies.
- Everything typed (TypeScript strict), validated at the boundary with zod, no `any`.

## 3. Suggested stack (change only after asking me)

- **Monorepo (pnpm workspaces), TypeScript strict.** `packages/core` (pipeline, schema, decision table, provider interfaces and adapters, source policy; web-standard APIs only, no Node-only imports), `apps/api` (**Hono**, runs on Workers and on Node via `@hono/node-server`), `apps/web` (**Vite + React + Tailwind** single-page app, served as static assets). Reason: the app is one streaming API endpoint plus a client UI, which Hono + a SPA runs on Cloudflare Workers and in Docker without framework-adapter friction. Next.js is deliberately not used: running it on Workers needs an adapter layer (Cloudflare currently recommends its `vinext` project over OpenNext for new Next.js apps), which adds risk for no benefit here. If I object to this choice, the fallback is Next.js with the Docker target first.
- **Provider-agnostic AI layer (see section 3b).** No direct SDK calls from pipeline code, only through the `LLMProvider` and `SearchProvider` interfaces. Models are configured per role, not hard-coded:
  - `extract` (cheap/fast): claim and opinion extraction, classification.
  - `verify` (stronger): reads fetched evidence and extracts per-source stance.
  - `judge` (stronger): second-pass check of verdicts.
- **Search and fetch are our own tools, not a provider's built-in web search.** Domain allow-listing is enforced in our code by filtering result domains against `config/sources.yaml`, so it behaves the same for every provider. Provider-native search (e.g. Anthropic's web search tool) may be added later as one optional `SearchProvider` implementation. **Read the current docs of each provider before using their API.** Do not rely on memory for tool names, parameters or pricing.
- Vision input for screenshots: send the image directly to the model, ask for transcription + context (platform, author, date, visible engagement) as structured JSON.
- Storage behind a small `Store` interface (claim cache, share links with expiry): SQLite file on a volume for Docker, **Cloudflare KV or D1** for Workers. No user accounts in v1. Rate limiting: in-memory/SQLite in Docker, Cloudflare's rate limiting (rules or the Workers rate-limit binding) on Workers.
- Tests: Vitest for unit tests, Playwright for one end-to-end smoke test.

## 3b. Providers and BYOK (bring your own key)

Goal: users can run checks with their own AI account, so the project doesn't have to carry API costs and nobody depends on one vendor. A hosted mode with the operator's key stays optional.

**Important: no subscription logins.** Consumer-plan logins (claude.ai Free/Pro/Max OAuth tokens etc.) must NOT be used as a backend in this app: Anthropic's terms don't allow third-party apps to route through them. BYOK means a normal **API key** from a provider's developer console, billed per token to the user. Document this clearly in the UI ("API key, not your chat subscription").

Interfaces (in `packages/core` or `lib/ai`):

```ts
interface LLMProvider {
  id: string;
  generateStructured<T>(args: { model: string; system: string; input: string | ImagePart[]; schema: ZodSchema<T>; maxTokens: number }): Promise<{ data: T; usage: Usage }>;
  supportsVision: boolean;
}
interface SearchProvider {
  id: string;
  search(query: string, opts: { allowedDomains: string[]; max: number }): Promise<SearchHit[]>;
}
```

**Search keys are BYOK too:** the settings page has a second key field for the `SearchProvider` (Tavily and Brave to start, the user picks, both behind the same interface, see section 3c; the settings page links to each vendor's signup page). Same handling rules as the LLM key. Without a search key the app can still classify claims and analyse opinions, but verdicts are limited to `vague_guess` or `unverifiable` with a clear "add a search key to verify" message.

Implementations for v1: one **OpenAI-compatible** provider (covers OpenAI, OpenRouter, Gemini's compatible endpoint via configurable `baseURL`, with presets for each in the settings UI). Post-v1: `AnthropicProvider` (native), then Ollama/vLLM as local presets of the same adapter where possible. Search: see section 3c. First implementation **Tavily**, second **Brave**, then Serper, Exa and Firecrawl as cheap adapters of the same interface. Use structured output / tool calling through the provider layer, and **fall back to JSON-mode plus zod validation with one repair retry** for models without native structured output.

BYOK behaviour:
- Settings page: choose provider, paste key, pick models per role (extract / verify / judge), with sane defaults per provider and a "Test key" button (tiny call).
- Key handling: stored only in the user's browser (`localStorage` for the web app, `chrome.storage.local` for the extension, never synced). Sent to our backend **per request over HTTPS in a header, never logged, never stored, never put in URLs, redacted from error reports**. Show this in plain words in the UI. Alternative mode "direct from browser" only for providers that allow it, as an option.
- Without a key and without hosted mode enabled: show a friendly "add your key" screen instead of an error.
- Hosted mode behind an env flag with a stricter rate limit and a spend cap.
- Cost transparency: show estimated and actual token cost per check (from provider usage fields and a price table in config), and enforce the per-run token budget.
- Model capability warnings: if a chosen model lacks vision, disable screenshot input; if it fails the structured-output self-test, warn that quality will be lower.
- Provider adapter tests with recorded fixtures (no live calls in CI).

Quality note: weaker or local models make more extraction mistakes. The verbatim check, the decision table and the judge pass are the safety net. The eval suite (section 9) must run per provider/model so users can see which combinations work.

## 3c. Search backends (user brings the key)

State of the market as of early December 2026, from vendor docs and comparison articles. **Prices and free tiers change often and some sources disagree; Claude Code must re-check each vendor's pricing and API docs before writing the adapter, and the settings page should link to the vendor's own signup page rather than quote prices.**

| Backend | Type | Free tier (as reported) | Rough price | Notes for this app |
|---|---|---|---|---|
| **Tavily** (first adapter) | LLM-ready: results with cleaned content | 1,000 credits/month, no credit card | basic search 1 credit, advanced 2; pay-as-you-go $0.008/credit | Lowest friction for friends (no card), has extract endpoint, domain include filter. A tool for trying it out rather than daily use at the free quota |
| **Brave Search API** (second adapter) | Independent index, raw results plus an LLM Context endpoint | Reports conflict: older sources say a free 2,000-5,000 queries tier, newer ones say it was removed in early 2026 and replaced by $5/month credits (about 1,000 requests) with a card required | about $5 per 1,000 requests | Own index (not Google/Bing), strong in agent benchmarks per Brave and independent tests, good choice for privacy-minded users. Check the current plan page |
| **Serper** | Google results (SERP) | reported 2,500 queries/month | roughly $0.30-$1 per 1,000 | Cheapest for volume, but returns only links/snippets: we do our own fetching anyway, so it fits |
| **Exa** | Semantic/neural search | reported $20 signup credit plus $10/month | about $7 per 1,000 | Good at "find the primary document", worth testing for statistics and quotes; domain include filter |
| **Firecrawl** | Search + scrape in one | 1,000 credits/month | from about $16/month | Returns page content directly, saves the fetch step; compact output |
| **SearXNG** (self-hosted) | Metasearch you run yourself | free | server cost | Only for the Docker target (can't run on Workers); user supplies the instance URL, JSON output must be enabled. Public instances are unreliable |

Not recommended as a v1 target: engines without an official API (scraping Google/DuckDuckGo breaks and violates terms), and vendors that need a sales call.

**Design rules that matter more than the vendor choice:**
- **Restrict at query time, not only after.** Filtering the open web's top 10 results down to the allow-list can leave nothing. The `SearchProvider` adapter must translate `allowedDomains` into the vendor's native domain filter (e.g. include-domains parameters) or `site:` operators grouped in chunks, and *then* filter again in our code as the safety net. Verify the exact parameters in each vendor's docs.
- **Query budget:** one search per claim by default, a second reformulated query only when the first yields no allow-listed hit. Cap total searches per check (default about 25) and show the user the count. Rough math: a text with 10 claims at about 2 searches each is around 20 credits, so a 1,000-credit free tier is only about 50 checks a month. Say that in the settings UI.
- **Primary-source hints:** for German claims add DE/EU domain groups first (see section 5), then international.
- **Adapter contract:** `search(query, { allowedDomains, max, region })` returns `{ url, title, snippet, publishedDate?, content? }`. If `content` is present (Tavily, Firecrawl), still run the verbatim check against it. Normalise errors (invalid key, quota exhausted, rate limited) into typed errors with friendly UI messages.
- **Key test button** for search keys (one cheap query), same as for the LLM key.

## 3d. Cloudflare Workers notes (read before M0, they shape the architecture)

From the Cloudflare docs (verify current values before relying on them):
- **CPU time vs waiting:** CPU time counts only work done by your code; waiting on `fetch()` calls (LLM, search, page fetches) does not count. Our pipeline is mostly waiting, which suits Workers. Free plan: 10 ms CPU per request; Paid plan: configurable up to 5 minutes (default 30 seconds).
- **Subrequests:** 50 per request on Free, 10,000 on Paid. One check makes many outgoing calls (LLM calls plus several searches and page fetches per claim), so the **Free plan is not enough**; plan for the Workers Paid plan (about $5/month at the time of writing, confirm) and let the operator (me) accept that cost for the public instance. Also enforce our own cap on calls per check.
- **Memory:** 128 MB per isolate, so fetched pages must be size-capped and streamed, no giant DOMs in memory.
- **Streaming:** responses can be streamed, so the SSE progress stream works. Keep it simple: one request streams the whole run.
- **Long runs:** if a check can exceed what a single streamed request should hold (many claims, slow models), split into a job (Cloudflare Queues or Workflows or a Durable Object) that the client polls or subscribes to. v1 can start with the single streamed request and a hard wall-time cap per check; design `runCheck()` as an async generator of progress events so either transport works.
- **No Node-only libraries in `packages/core`:** no `jsdom` or `fs`. For HTML to text use `HTMLRewriter` or a small pure-JS parser (for example `linkedom` or `htmlparser2` based Readability) in M3. Use Web Crypto instead of Node `crypto`. Run `wrangler dev` in CI so incompatibilities show up early.
- **Secrets:** operator keys (hosted mode only) live in Worker secrets; user keys are never persisted and never logged. Disable or filter request header logging in Workers Logs.
- **Abuse:** BYOK means abuse costs the operator only Workers requests. Use Cloudflare rate limiting and optionally Turnstile on the check endpoint if abuse appears.

## 4. Pipeline (core of the app)

```
input (text | url | image)
  -> 1. ingest & normalize
  -> 2. segment into statements
  -> 3. classify each: fact-claim | opinion | prediction | question/other
  -> 4. for fact-claims: make atomic, decontextualized, checkable ("check-worthy" filter)
  -> 5. verify each claim (search + fetch, allow-listed domains), in parallel, capped
  -> 6. judge pass (separate call): do the cited sources really support the verdict?
  -> 7. analyze opinions (how to weigh, how to criticise)
  -> 8. score (mostly deterministic code, see section 6)
  -> 9. render result + export
```

Stream progress to the UI via SSE (server-sent events): "Reading input", "Found 9 claims", "Checking claim 3/9", and so on.

### Step details

1. **Ingest.** Text: trim, cap length. URL: SSRF-safe fetch, extract main text (Readability-style), keep title, publisher, date. Image: vision transcription, keep author/date/platform. Detect language (DE/EN to start) and reply in the input's language.
2-3. **Segment + classify.** One structured-output call returns the list of statements with `type`, character offsets into the normalized text (needed for highlighting) and a short `rationale`.
4. **Atomize.** Rewrite each fact-claim so it stands alone: resolve pronouns, add time and place context ("he" becomes "Politician X", "last year" becomes "2025"). Mark claims that are too vague to check as `vague guess` candidates, and claims about the future as `prediction` (these go into the opinion/analysis list, not the verdict list).
5. **Verify = evidence gathering (LLM) + verdict (code).**
   - *Gather:* per claim, search via `SearchProvider`, drop every result outside the allow-list, prefer primary sources and established fact-checkers, fetch pages, and have the LLM extract per source: `stance` (supports / contradicts / mixed / irrelevant), the **verbatim passage**, and the publication date.
   - *Verbatim check (code):* the passage must appear in the fetched page text (normalized whitespace and quotes). If not, that evidence is discarded. This kills fabricated citations without needing screenshots.
   - *Decide (code):* `lib/decide.ts` is a pure function from evidence list to verdict, confidence and explanation key, following a decision table: 1 Tier-1 supporting and none contradicting gives `true`; 2 independent Tier-2 supporting gives `true`; Tier-1 contradicting gives `false`; evidence with stance `mixed` (the statement is literally right or partly right, but a verified source shows missing context, wrong baseline or selective framing) from one Tier-1 or two independent Tier-2 sources gives `misleading`, and the explanation must name the missing context; same-tier conflict, or only Tier-3, or nothing found gives `unverifiable`; claims with no checkable content stay `vague_guess`. Independence: sources that cite the same origin count once. Recency: outdated evidence is flagged. Unit-test this function heavily, with no API calls.
   - Output per claim: verdict, one-sentence explanation, 1 to 3 sources (title, publisher, URL, date, verbatim passage, tier), `confidence`. Cache by normalized claim hash plus a TTL.
   - *Triage logging:* log claim text, check-worthiness decision and final verdict (no user identifiers, only if storage is enabled) so a cheap triage classifier can be trained later.
6. **Judge.** A second call that sees only claim + verdict + sources (not the user's framing) and answers "do these sources support this verdict?" If not, downgrade to `unverifiable`.
7. **Opinions.** For each opinion: type (value judgment, recommendation, interpretation, prediction), the underlying value or assumption, "how to weigh it" (what evidence would matter, who tends to hold it, is it a matter of taste or contested science), "how to criticise it" (strongest counterarguments, hidden assumptions, missing perspectives), and 1 to 2 neutral questions to ask. Stay even-handed: criticism and defence both, no political side-taking.

## 5. Source policy (`config/sources.yaml`)

Tiered, editable, versioned in git, with a short rationale per entry.

- **DE/EU first:** list German and EU sources before international ones, and give the search step a region hint so German claims are checked against German primary sources first (Destatis, Bundesbank, RKI, Bundestag/Bundesrat documents, Bundesverfassungsgericht/BGH, EU institutions and Eurostat). International bodies (WHO, IMF, OECD, UN) come as a second layer.
- **Tier 1, primary:** statistical offices (Destatis, Eurostat, national equivalents), official bodies (WHO, central banks, courts, parliaments), peer-reviewed journals/PubMed, original documents.
- **Tier 2, established fact-checkers and wire services:** IFCN-signatory fact-checkers (e.g. Correctiv, dpa-Faktencheck, tagesschau Faktenfinder, AFP Faktencheck, Snopes, PolitiFact), Reuters, AP, dpa.
- The file is community-editable: each entry needs `domain`, `tier`, `region`, `rationale`, and a link to the evidence for its reputability (e.g. IFCN signatory page). Changes go through pull requests with that rationale.
- **Tier 3, context only:** encyclopedias and quality press. May explain background, never alone enough for `true`/`false`.
- Rules: verdict `true`/`false` needs one Tier-1 source, or two independent Tier-2 sources. Tier 3 alone gives at most `unverifiable` with a "see also" note.
- Blocklist for known disinformation/content-farm domains. Ask me to review the first version of this file before M2 is merged.
- Show the tier as a small badge next to each source in the UI.

## 6. Output schema and grading

Define in `lib/schema.ts` with zod and reuse for API, UI and tests.

```ts
type Verdict = "true" | "false" | "misleading" | "unverifiable" | "vague_guess";

type Claim = {
  id: string;
  text: string;                 // atomized claim
  span: [number, number];       // offsets in original text
  verdict: Verdict;
  confidence: "low" | "medium" | "high";
  explanation: string;          // 1-2 sentences, plain language
  sources: { title: string; publisher: string; url: string; date?: string; tier: 1 | 2 | 3; stance: "supports" | "contradicts" | "mixed"; passage: string /* verbatim, verified in code */ }[];
};

type Opinion = {
  id: string;
  text: string;
  span: [number, number];
  kind: "value_judgment" | "recommendation" | "interpretation" | "prediction";
  underlyingAssumption: string;
  howToWeigh: string[];
  howToCriticise: string[];
  questionsToAsk: string[];
};

type Result = {
  language: "de" | "en";
  claims: Claim[];
  opinions: Opinion[];
  grades: { factfulness: Grade; neutrality: Grade; opinionShare: Grade };
  summary: string;              // max 3 sentences, neutral
  limitations: string[];        // e.g. "2 claims could not be checked"
  meta: { createdAt: string; providerId: string; modelVersions: Record<string, string>; sourcePolicyVersion: string; cost?: { inputTokens: number; outputTokens: number; estimatedUsd?: number } };
};
```

### Grades (0 to 100 plus a letter/label, with the maths shown in the UI)

- **Factfulness** = computed in code from the claims: weighted share of `true` among checkable claims, `false` weighs heaviest, `misleading` counts as a partial miss (between `true` and `false`), `unverifiable` and `vague_guess` lower the score less than `false` but still count. Weights live in config and are unit-tested. Show "based on N claims" and warn if N < 3 ("too little to grade").
- **Neutrality** = the one LLM-judged score: loaded words, one-sided framing, missing counter-perspectives, emotional manipulation, cherry-picking. The model must list the concrete phrases it based the score on; no phrases means no penalty. Rubric lives in `prompts/neutrality.md` with 3 anchored examples (low/mid/high).
- **Opinion share** = share of statements (by count and by words) that are opinions or predictions. This is descriptive, not good or bad. Label it as such so people don't read "high opinion" as "bad".
- Never show one combined "truth score". Three separate numbers on purpose.

## 7. UI

- One page, one big input with tabs: **Text**, **Link**, **Screenshot** (paste with Ctrl+V, drag and drop, file picker). Example chips under the box ("Try a sample").
- Progress view while streaming.
- Result page, top to bottom:
  1. The three grades as cards, each with a "why" expander.
  2. Original text with inline highlighting (green / red / orange / grey / yellow for `true` / `false` / `misleading` / `unverifiable` / `vague_guess`, blue underline for opinions; each also has its own icon and text label). Click a highlight to scroll to its entry.
  3. **Facts table:** claim, verdict badge, short explanation, sources (with tier badges). Filter by verdict.
  4. **Opinions list:** accordion per opinion with "How to weigh it" and "How to criticise it".
  5. Limitations box and a "How this was checked" link (sources policy, models, date).
- Share link and exports: copy as Markdown, download PNG share card, print stylesheet. Also a JSON download.
- Accessibility: colour is never the only signal (icons and text labels on badges), keyboard navigable, dark mode, mobile-first (people paste from their phone).
- i18n from the start (`de`, `en`), default by browser language.

## 8. Milestones (stop and report after each)

**M0, Setup.** Repo with MIT `LICENSE`, pnpm monorepo (`packages/core`, `apps/api` with Hono, `apps/web` with Vite + React + Tailwind), lint/format/test tooling, env handling, `README.md`, `CONTRIBUTING.md`, issue templates, CI workflow, i18n scaffolding (`de`, `en`). Acceptance: `npm run dev`, `npm test`, `npm run build` all pass.

**M1, Schema + mocked UI.** zod schema, fixture results (3 realistic ones), full result page rendered from fixtures, no AI yet. Acceptance: result page looks right on mobile and desktop, highlights click-scroll correctly.

**M2, Text pipeline + provider layer.** `LLMProvider`/`SearchProvider` interfaces with the OpenAI-compatible implementation (text input only, DE + EN) and one search provider, steps 2 to 8 for plain text, source config, evidence extraction with verbatim check, `decide.ts` decision table with unit tests, judge pass, scoring code with unit tests, SSE progress. Acceptance: golden set (section 9) runs end to end on at least two different OpenAI-compatible endpoints (e.g. OpenRouter and Gemini), no verdict without a verified passage from an allow-listed source, cost per run logged.

**M2b, BYOK.** Settings page (provider, key, models per role, "Test key"), per-request key header handling with log/error redaction tests, "add your key" empty state, cost display, capability warnings. Acceptance: a check works with only a user-supplied key and the server has no provider key configured; a test proves keys never appear in logs, responses or stored data.

**M3, URL + screenshot input.** SSRF-safe fetcher with tests, readability extraction, vision transcription, paywall/blocked-page handling ("could not read this page, paste the text instead"). Acceptance: 5 sample URLs and 5 sample screenshots work; SSRF test suite passes.

**M4, Hardening.** Rate limiting, input caps, prompt-injection test cases, error states, retry with backoff, claim cache, logging without storing inputs. Acceptance: abuse test script passes.

**M5, Polish + share.** Share links with expiry, exports, print view, DE/EN copy, a11y audit, an "About / how it works / limits" page, landing page. Acceptance: Lighthouse a11y ≥ 95, one Playwright e2e test.

**M5b, Source suggestions + admin review (added 2026-12-02).** When a check finds hits only from domains that are neither on the allow-list nor blocked, the app may *suggest* them for review. It never cites them: the hard rule "nothing outside `config/sources.yaml` may be cited" stays. Design:
- *Collect (hook in M2):* the allow-list filter returns the dropped, non-blocked hits instead of discarding them silently, so the pipeline can pass them on. Trigger only when a claim ended `unverifiable` because no listed source was found, to keep volume and cost low.
- *Assess:* a cheap LLM call per candidate domain (`extract` role, run at most once per domain per N days) rates neutrality, track record/editorial standards, ownership/funding transparency and primary-vs-secondary nature, quoting concrete evidence (about page, impressum, corrections policy, IFCN/press-council membership). It proposes a tier and region, or "unclear". The assessment is a hint for the human, never an approval.
- *Store:* behind the `Store` interface (SQLite / KV or D1): domain, example URL, proposed tier/region, assessment text, hit count, first/last seen. **No claim text, input text, user identifiers or keys are stored**, so the privacy rule holds. Dedupe by domain and cap the queue size.
- *Admin UI:* a separate `/admin` route, disabled unless `ADMIN_TOKEN` (or Cloudflare Access on Workers) is configured; never exposed to normal users. List with sort by hit count, show the assessment and a link to the site, and per entry: **Accept** (generates a ready-to-paste `sources.yaml` entry with rationale and evidence link, or a PR draft), **Reject** (remembered so it is not suggested again), **Block** (blocklist entry draft). Nothing changes `sources.yaml` automatically; accepted entries go through the normal PR review in `CONTRIBUTING.md`.
- *Public-instance note:* on a public instance the queue is filled by anyone's checks, so treat entries as untrusted input (spam or a site promoting itself by feeding the tool its own URLs): sanitize and escape everything shown, rate-limit insertions per IP, and show hit counts from distinct requests, not raw counts.
- Acceptance: a mocked run with an unlisted domain produces a queue entry, the claim is still `unverifiable` (the domain is never cited), the entry carries no input text, the admin route returns 404/401 without the token, and Accept produces a valid entry that `parseSourcePolicy` accepts.

**M6, Deploy (container-first).** Multi-stage `Dockerfile` that builds `apps/web` and runs `apps/api` via `@hono/node-server` (serving the static assets too), small final image, non-root user, healthcheck endpoint, SQLite on a mounted volume. GitHub Actions builds and pushes `linux/amd64` + `linux/arm64` images to GHCR on tags. Ship `docker-compose.yml` (app + volume) and a ZimaOS custom-app compose file with sensible labels/ports, plus `docs/deploy-zimaboard.md` and `docs/deploy-proxmox.md` (Docker in a VM or LXC, behind a reverse proxy such as Caddy/Nginx Proxy Manager or a Cloudflare Tunnel, HTTPS required because keys travel per request). Security notes for exposing a home server publicly: rate limiting at app and proxy level, no key logging in proxy access logs, SSRF-safe fetcher (M3), Impressum and privacy page. Acceptance: `docker run` from the published image works on a clean machine with only env vars for optional settings; the ZimaOS import works; hosted mode (operator keys) stays off by default.

**M6b, Cloudflare Workers deploy.** `wrangler.jsonc` with `apps/api` as the Worker and `apps/web` as static assets, `nodejs_compat` only if needed, KV/D1 bindings behind the `Store` interface, rate-limit binding, a Workers spending limit, and a GitHub Action or documented `wrangler deploy` flow. `docs/deploy-cloudflare.md` covers: requires the **Workers Paid plan** for realistic use (see 3d), Workers Logs configured so request headers (which carry user keys) are never logged, and the privacy page stating that traffic passes through Cloudflare. Acceptance: a full check (streaming progress included) works on a deployed Worker with only user-supplied keys; the same eval suite passes against the Worker and the Docker image.

**M7, Browser extension (after the web app is stable).** Manifest V3 extension as a thin client of the same backend: side panel with the shared result UI, right-click "EZ-Check this" on selected text, "check this page" via page text extraction, screenshot of the visible tab, BYOK key in `chrome.storage.local`, minimal permissions (`activeTab`, `sidePanel`, `contextMenus`, `storage`; no blanket host access). Shared code lives in `packages/core` and `packages/ui` in a monorepo (set this up in M0 if M7 is certain, otherwise refactor before M7). Acceptance: install unpacked in Chrome, check a selected tweet and a full article page, key persists, store-listing privacy text drafted. Firefox support is a stretch goal.

## 9. Evaluation (do not skip)

Create `evals/golden/` with ~30 inputs and expected outcomes (verdict per claim, opinion vs fact classification):

- clear true, clear false, outdated-but-once-true claims, statistic with missing context, satire, quote misattributions, vague statements ("many people say"), pure opinion, mixed posts, predictions, screenshot of a tweet, non-English post, prompt-injection attempt in the text, an empty/garbage input.
- `npm run eval` prints per-case pass/fail plus aggregate precision on `false`/`true` verdicts and the share of wrongly-confident verdicts. The metric that matters most: **false positives on `true`/`false`** (confidently wrong). Prefer `unverifiable` over a wrong call.
- Keep expected answers in plain JSON so I can add cases myself.
- Run the suite **per provider/model** (`npm run eval -- --provider openai-compatible --model X`) and write a small compatibility table (`docs/models.md`) of which combinations pass, so BYOK users know what works.
- Unit tests for `decide.ts` and the verbatim check need no API at all and run in CI on every commit.

## 10. More ideas and ways to use it (backlog, don't build before M6)

Distribution and input:
- **Bookmarklet / Firefox extension** (the Chrome extension itself is milestone M7).
- **Share-sheet / PWA target** so a post can be shared straight from the phone's social app.
- **Messenger bot** (Telegram/WhatsApp): forward a message from the family chat, get the verdict card back. Probably the highest-impact channel for the "forwarded chain message" problem.
- **Video/podcast input:** YouTube URL, fetch transcript, check claims with timestamps.
- **PDF and article batch mode** (upload several, compare).
- **Public API** with key, for newsrooms and other apps.

Features:
- **Compare two sources** on the same event: claim overlap, where they diverge, framing differences.
- **Claim memory:** a public, searchable index of already-checked claims ("this one has been going around, checked on date X"), with re-check when sources change.
- **Time-travel check:** "was this true at the time of the post?" (outdated claims flagged as `outdated`, possible 6th verdict later).
- **Context card for numbers:** statistic is correct but compared against the wrong baseline, with the right baseline shown.
- **"Explain it simply" and "ELI12" toggle**, plus reading-level display.
- **Emotional-manipulation view:** highlights urgency, outrage bait, fear appeals, with explanations.
- **Image provenance helper:** reverse-image search links and metadata hints (no AI-image verdicts, they are unreliable; just point to tools).
- **Quote check:** did this person actually say this, first appearance of the quote.
- **Argument map** for long texts: claims, premises, conclusions.

Audiences:
- **Schools / media literacy mode:** teacher view with worksheet export, "find the opinion in this text" exercises, class-shareable result links. (Good fit for the teaching angle if you ever want to put this in a classroom.)
- **Journalists:** claim list as a pre-publication checklist, exportable with sources.
- **Editors/moderators:** triage queue, sort by check-worthiness.
- **Families:** the messenger bot above, with a "send this reply to Grandma" button that produces a kind, short explanation.

## 11. Open decisions (ask me, one short batch of questions at the start of M0; section 1b is already decided)

1. Domain name and which target runs the public instance: Cloudflare Workers (Paid plan) or the ZimaBoard/Proxmox image (both must work). A public German site needs an Impressum and a privacy policy (DSGVO); ask me for the details to put in.
2. Confirm the stack change in 3 (Hono + Vite/React instead of Next.js) before M0. Default if I say nothing: go with it.
3. Name check: keep "EZ-Factcheck" or pick another.
4. Default per-check token budget and the default model suggestions per provider preset.

## 12. Definition of done for v1

- All milestones M0 to M5 merged, eval suite green, no known path where a verdict appears without a cited allow-listed source.
- `README.md` explains setup, env vars, how to edit the source policy, how to add eval cases.
- A "Limits" page is live and linked from every result.
