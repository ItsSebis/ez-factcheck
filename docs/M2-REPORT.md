# M2 report: text pipeline and provider layer

Status 2026-12-03: **all M2 acceptance criteria are met; ready for your merge decision.** Nothing is pushed. All work is local commits on `main` (`02d5707` to `b92f99a`, 21 commits since M1).

PLAN.md's convention is to stop and report after each milestone, so M2b (BYOK settings) has not been started.

## Acceptance criteria (PLAN.md section 8, M2)

| Criterion                                                                                                            | Result                                                                                                                                                                     |
| -------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `LLMProvider` / `SearchProvider` interfaces, OpenAI-compatible implementation (text, DE and EN), one search provider | Done: `OpenAICompatibleProvider` (OpenRouter, Gemini and OpenAI presets), `TavilyProvider`                                                                                 |
| Steps 2 to 8 for plain text                                                                                          | Done: segment and classify, atomize, search, evidence, verdict (code), judge, opinions, neutrality, scoring. `runCheck()` is an async generator of progress events         |
| Source config, evidence extraction with verbatim check                                                               | Done: `config/sources.yaml` (fetch-verified, see below), `verbatim.ts` with a splice guard                                                                                 |
| `decide.ts` decision table with unit tests                                                                           | Done, pure function, no API calls in its tests                                                                                                                             |
| Judge pass                                                                                                           | Done, can only downgrade a verdict                                                                                                                                         |
| Scoring code with unit tests                                                                                         | Done: factfulness, opinion share, neutrality (weights in config)                                                                                                           |
| SSE progress                                                                                                         | Done: `POST /api/check`; **checked live over real HTTP** with real keys on 2026-12-03 (all event types streamed, keys absent from stream and server log)                   |
| Golden set runs end to end on at least two OpenAI-compatible endpoints                                               | Done: OpenRouter and Gemini, 35 cases (table below)                                                                                                                        |
| No verdict without a verified passage from an allow-listed source                                                    | Enforced in code (`true`, `false` and `misleading` need verified quotes from listed sources) and by tests; 0 confidently wrong verdicts in every eval since the last fixes |
| Cost per run logged                                                                                                  | Done: `result.meta.cost` (tokens and USD where the provider reports it), per-run budgets, eval runner logs cost per case                                                   |

## Eval results on the final code (35 golden cases)

| Endpoint          | Models (extract / verify / judge)                | Passed   | Ideal | Confidently wrong         | Median per check  | Cost                                       |
| ----------------- | ------------------------------------------------ | -------- | ----- | ------------------------- | ----------------- | ------------------------------------------ |
| OpenRouter        | gpt-5-nano / claude-haiku-5.5 / claude-haiku-5.5 | 35 of 35 | 27    | 0 of 20 decisive verdicts | 24 s (worst 59 s) | $0.08 per full run, about $0.002 per check |
| Gemini (free key) | gemini-3.5-flash-lite for all roles              | 35 of 35 | 26    | 0 of 20 decisive verdicts | 10 s (worst 34 s) | $0                                         |

"Ideal" means the best verdict for the case, not only an acceptable one. The remaining non-ideal cases are mostly `unverifiable` where a source exists but retrieval did not return a usable passage. That is the safe direction by design: the pipeline prefers `unverifiable` to a wrong call. Details and the model comparison are in `docs/models.md`.

The live HTTP check (3 sentences, OpenRouter plus Tavily): the 2023 unemployment claim came back `true` with one Tier 1 source, "mehr als 100 Millionen Einwohner" `false` with one Tier 1 source, one opinion found, neutrality 65, cost $0.0047 and 2 search credits.

## What was built

- **`packages/core`:** source policy (`sources.ts`), verbatim check (`verbatim.ts`), decision table (`decide.ts`), scoring (`scoring.ts`), language cross-check (`language.ts`), provider layer (`providers/`: OpenAI-compatible adapter with structured-output fallback, repair retry, typed errors and secret redaction; Tavily adapter; run budget), allow-list search (`search.ts`), and the pipeline (`pipeline/`).
- **Prompts** are plain markdown in `prompts/*.md`, built into `generated.ts` by `pnpm prompts:build`; a test checks they are in sync and pins the rules found by the evals.
- **`apps/api`:** `POST /api/check` streams events as SSE. Keys come per request from headers (`X-LLM-Provider`, `X-LLM-Key`, `X-Search-Key`), are never stored or logged, and are redacted from every event.
- **`evals/`:** 35 golden cases in plain JSON (`evals/golden/`, add your own), and `pnpm eval` with per-case pass/fail, confidently-wrong rate, a USD and token cap, `--repeat` for variance, `--models`, `--provider` and `--delay-s` for rate-limited free tiers.

## What the evals found and fixed during M2

The live evals found nine real bugs that unit tests with scripted models could not. Each is fixed, with a regression test:

1. A bare table row produced a wrong `false` (passage guards added).
2. A claim about 2023 was flagged "outdated" (`refPeriod` replaces a boolean; the recency check applies only to claims about the present).
3. Tier 3 sources crowded out primary sources in search (search is Tier 1 and 2 only).
4. The model gave `:[` as a search query (unusable queries fall back to the claim text; JSON-array queries are normalized).
5. A source covering one year of a three-year claim became `misleading` (evidence and judge prompts).
6. A quote spliced across two tables, or across search-result chunks, gave a wrong `false` (the verbatim check rejects elisions that bridge a gap).
7. A figure for another year was read as a contradiction (prompt fix plus an `other_period` code guard).
8. A claim with an unnamed referent ("Die Opposition kritisierte das Vorgehen scharf") got `true` from unrelated 1982 and 2012 Bundestag articles (segment, evidence and judge prompts now require a named referent).
9. A small model called a short German greeting English about 1 time in 10 (stopword cross-check in code).

Full account, including the source verification: `CHANGES-VERIFICATION.md`.

## Decisions made in this milestone

- Tier 3 German newspapers kept; nih.gov stays Tier 1 (with a note to judge the underlying article).
- OpenRouter models: gpt-5-nano for extract, **claude-haiku-5.5** for verify and judge (switched from deepseek-v4-pro because it matched it on safety and quality, about 3 times faster and about 6 times cheaper). Gemini: flash-lite for all roles (free tier).
- A cross-tier conflict is resolved by tier precedence in `decide.ts` (my reading of PLAN.md, flagged earlier).
- Decision frameworks (OpenAI Decisions API, TypeSafe Jev, rules engines): skipped for `decide.ts`; reasons in `docs/decision-models.md`.
- `refPeriod` pulled forward from the "time-travel" backlog item; `known_at_speech` deferred to M3 (needs a statement date).
- Eval spend: about $1.8 of the $5 on OpenRouter, plus about 440 Tavily credits in eval runs.

## Known limits (be aware before relying on it)

- **Small golden set.** 35 cases and about 77% ideal verdicts. Zero confidently wrong verdicts on this set is encouraging but not a guarantee; each round of new test text found a new bug, so more bugs probably exist. Add more cases, especially in the style of real posts (satire, misattributed quotes, screenshots-as-text).
- **Retrieval is the main weakness.** Many true claims end `unverifiable` because the search returns pages about the topic without the exact figure. Tavily `advanced` depth recovered one of three weak cases in a small test; it is not the default and costs 2 credits per search.
- **Search is Tavily only.** The Brave adapter is not built (its key is empty).
- **Sources not fully verified.** Several sites refuse automated fetches (OECD, UN, IPCC, the journals, the German newspapers, BBC, Guardian), and the IFCN directory is JavaScript-only. The list of what could not be checked is in `docs/sources-verification.md`.
- **Gemini on the free tier** rate-limits per minute (burst runs fail) and returns 503 now and then; stronger Gemini models were unavailable. Results above used one request at a time with pauses.
- **Neutrality** is an LLM judgement: spread about 2 points on three cases, but only three cases were measured.
- **Workers:** `apps/api/src/node.ts` reads `config/sources.yaml` from disk. A Cloudflare Workers build (M6b) will need the policy bundled instead.
- **Nothing is deployed or pushed**, and the web app still shows the mocked fixtures; it is not wired to the API yet.

## Not in M2 (next)

- **M2b, BYOK:** settings page, "Test key", empty state, cost display, and the test proving keys never appear in logs, responses or stored data. The route and redaction exist; the page and the proof do not.
- The unlisted-sources hook exists (`unlisted_sources` event, no input text) for **M5b**; the queue, assessment and admin UI do not.
- Wiring the web UI to the SSE route (progress view) belongs with M2b and M4.

## What I need from you

1. **Merge decision.** Merge M2 (or tell me what to change first). Nothing has been pushed; say if and where to push.
2. **Optional:** enable billing on the Gemini key if you want strong Gemini models in the comparison; otherwise flash-lite stays.
3. **Optional:** open the IFCN directory in a browser and confirm AFP, Snopes, PolitiFact and FactCheck.org are listed (I could not read it).
