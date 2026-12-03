## Status

**Done**

- **M0 (d6b886b):** pnpm monorepo with `packages/core`, `apps/api` (Hono, with a Node entry in `node.ts`) and `apps/web` (Vite, React, i18n). It also has CI, README, CONTRIBUTING, issue templates, an MIT license and `.env.example`.
- **M1 (82bf944):**
  - `packages/core/src/schema.ts` holds the zod schema.
  - Three fixtures: `bus-de`, `tea-en` and `nokey-de`.
  - The web app has a mocked result UI: grades, highlighted text, facts table and opinions list.
  - Tests for the fixtures and for segment building.

**Not started**

- No provider layer, search adapter, `config/sources.yaml`, `decide.ts`, scoring or SSE exists yet.
- `evals/golden/` doesn't exist either, and M2's acceptance needs it.

## M2 todo

All of this is in `packages/core`, web-standard APIs only, unless noted.

1. **Source policy**
   - Draft `config/sources.yaml` with `domain`, `tier`, `region`, `rationale` and an evidence link per entry. Add a blocklist and a `version` field.
   - Write a zod loader and validator with tests: unique domains, tier values, and the blocklist never overlapping the allowlist.
   - Add domain matching (subdomains) and region ordering, DE/EU first.
2. **Provider layer**
   - Define the `LLMProvider` and `SearchProvider` interfaces and typed errors (invalid key, quota, rate limit).
   - Build the OpenAI-compatible adapter with a configurable `baseURL`. It uses structured output where supported and otherwise JSON mode with zod validation and one repair retry. It reports usage.
   - Test it with recorded fixtures, no live calls.
3. **Search adapter (Tavily first)**
   - Translate `allowedDomains` into Tavily's include-domains filter, then filter again in our code.
   - Add the query budget: one search per claim, a second only if the first has no allow-listed hit, and a cap of about 25 per check.
   - Brave is the second adapter and can come after M2 if time is short.
     3b. **Unlisted-hit hook:** the allow-list filter returns dropped, non-blocked hits (domain and example URL only) alongside the kept ones, so M5b can build source suggestions on it. They are never cited.
4. **Verbatim check:** a pure function that normalizes whitespace and quotes and requires the passage to appear in the fetched or returned page text. Tests included.
5. **Pipeline steps** (prompts in `prompts/`, the user text always inside delimited blocks)
   - Segment, classify and atomize.
   - Evidence gathering: search, allowlist filter, fetch with a size cap, then per-source stance and passage extraction.
   - Opinion analysis.
   - Neutrality, using `prompts/neutrality.md` with 3 anchored examples.
6. **`decide.ts`:** a pure decision table covering the tiers, independence, `misleading` from `mixed` stance, recency flags and the `vague_guess` rule. Heavy unit tests.
7. **Judge pass:** a separate call that sees only claim, verdict and sources, and downgrades to `unverifiable` on a "no".
8. **Scoring:** factfulness from weights in config, opinion share by count and by words, and a "too little to grade" warning when N < 3. Unit tests.
9. **`runCheck()` as an async generator of progress events**, with per-run token budget and cost accounting. The Hono route in `apps/api` exposes it over SSE, taking the keys from request headers for now. The full M2b settings UI and log-redaction tests come after.
10. **Evals:** a first `evals/golden/` set in plain JSON (aiming for ~30 over time) and an `npm run eval` script that prints pass/fail and the confidently-wrong rate. Run it against two OpenAI-compatible endpoints.
11. **Before coding each adapter,** I'll re-read the current Tavily and provider docs for parameters and pricing instead of relying on memory.

## What I need from you

**Before I start**

- **Section 11 decisions.** I don't see them recorded. Confirm the Hono + Vite/React stack (already built), the name "EZ-Factcheck", and a default per-check token budget with default models per preset. If you say nothing, I'll use a 60k-token budget and cheap/strong model pairs on OpenRouter and Gemini.

**Needed to finish M2**

- **`sources.yaml` review.** I'll commit a first draft, and you review it before M2 is merged, as PLAN.md requires. I'd like your call on the contested entries: which quality-press outlets get Tier 3, and what goes on the blocklist.
- **API keys, used locally only and never committed.** I'll read them from env vars in a git-ignored `.env`.
  - A Tavily key (free tier, no card).
  - An OpenRouter key and a Gemini key, for the two-endpoint acceptance run.
  - Only if you want Brave in M2, a Brave key too. Its plan and card requirements are unclear.
- **Ok to spend a few dollars** on eval runs, or a cap you'd rather set.

I can start on items 1, 4, 6 and 8 (the pure, key-free parts) right away.

## Progress (updated 2026-12-03)

- Done: items 1, 3, 3b, 4, 6, 8 (key-free parts and provider layer) and 5, 7, 9 (pipeline steps, prompts, judge pass, `runCheck()` as an async generator with progress, warning and diagnostics events).
- Live runs against OpenRouter (gpt-5-nano + deepseek-v4-pro) and Tavily: both claims of the sample text usually get the right verdict with verified Tier-1 quotes; failures degrade to `unverifiable`, never to a wrong verdict. A run takes 50 to 120 seconds, dominated by deepseek-v4-pro latency.
- Done 2026-12-03: SSE route `POST /api/check` (per-request key headers, redacted events). Golden set (31 cases in `evals/golden/`) and runner (`pnpm eval --help`): per-case pass/fail, confidently-wrong rate, cost cap (default $5), `--repeat` for neutrality variance, results in git-ignored `evals/results/`.
- Done 2026-12-03: full evals on both endpoints (OpenRouter 31/31 passed, 25 ideal; Gemini 30/31 passed, 24 ideal; 0 confidently wrong on both), write-up in `docs/models.md`.
- Done 2026-12-03: sources.yaml and golden facts fetch-verified (CHANGES-VERIFICATION.md), refPeriod added, three eval-found bugs fixed (partial coverage, spliced quotes, other-year passages), OpenRouter verify/judge switched to claude-haiku-5.5 (see docs/models.md).
- Done 2026-12-03: neutrality variance measured (about 2 points), unnamed-referent and other-year bugs fixed.
- Done 2026-12-03: de-smalltalk language detection (stopword cross-check, `language.ts`).
- Done 2026-12-03: M2 wrap-up report `docs/M2-REPORT.md`; live HTTP check of `/api/check`; Gemini rerun on the final code (35/35 passed, 26 ideal, 0 confidently wrong).
- Open: your merge decision; strong Gemini models if billing is enabled. The golden expectations (esp. the "true" facts) still need your review.
