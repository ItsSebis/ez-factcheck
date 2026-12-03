# Model comparison (golden evals)

Measured 2026-12-03 with `pnpm eval` on the 31-case golden set (`evals/golden/`). Both runs used the pipeline as committed at that point, Tavily basic search, and one run per case. Raw results are in `evals/results/` (git-ignored, local only).

|                                                                       | OpenRouter                                                                    | Gemini (free key)                                                                       |
| --------------------------------------------------------------------- | ----------------------------------------------------------------------------- | --------------------------------------------------------------------------------------- |
| Models (extract / verify / judge)                                     | `openai/gpt-5-nano` / `deepseek/deepseek-v4-pro` / `deepseek/deepseek-v4-pro` | `gemini-3.5-flash-lite` for all roles                                                   |
| Passed (acceptable verdict on every expectation)                      | 31 of 31                                                                      | 30 of 31                                                                                |
| Ideal verdict on every expectation                                    | 25 of 31                                                                      | 24 of 31                                                                                |
| Confidently wrong (true, false or misleading against the expectation) | 0 of 19 decisive verdicts                                                     | 0 of 19 decisive verdicts                                                               |
| Errored runs                                                          | 0                                                                             | 1 (a 503 "high demand" from the free tier)                                              |
| Time per case                                                         | 6 to 158 s, typically 50 to 100 s                                             | 1 to 6 s                                                                                |
| Whole run                                                             | 753 s at concurrency 3                                                        | 411 s at concurrency 1 including 10 s pauses between cases (about 110 s of actual work) |
| Cost                                                                  | $0.34                                                                         | $0 (free tier; token counts are reported, cost is not)                                  |

## What the numbers say

- **Safety held on both.** Neither endpoint produced a confidently wrong verdict, including on the three prompt-injection cases and the false-fact cases. Failures degrade to `unverifiable`.
- **Quality is close, speed is not.** The two ideal counts differ by one case, which is within run-to-run noise at n=31 and one run each. Gemini's flash-lite finished a check in a few seconds where deepseek-v4-pro needs about a minute.
- **The weaker results differ in cause.**
  - OpenRouter: 3 hit the 90 s LLM timeout (since raised to 180 s). On reruns the remaining misses were retrieval (sources judged `irrelevant`). With Tavily `advanced` depth one of three recovered.
  - Gemini: `unverifiable` on four true or false facts (EU 35 members, Grundgesetz 1949, the 2023 unemployment rate, the WHO pandemic declaration) plus one 503. Gemini's rate limit is also per minute: a burst run at concurrency 2 failed 22 of 31 runs, while the sequential run with pauses worked.

## What is not measured yet

- **Neutrality variance.** Needs `pnpm eval --repeat 3 --tag neutrality`; not run.
- **Repeatability.** One run per case. The same case can differ between runs (the 2023 unemployment claim passed with `true` in earlier runs and came back `unverifiable` in later ones).
- **Strong Gemini models.** Not usable on the free key (503 or 429 on 2026-12-02), so the comparison is flash-lite against deepseek-v4-pro, not like for like.
- **Cost on Gemini with billing.**

## Faster verify models on OpenRouter (second round, same day)

The first comparison showed deepseek-v4-pro needing about a minute per check, with timeouts. Three faster models were tried as verify and judge (extract stayed `openai/gpt-5-nano`) on the same golden set, which had grown to 34 cases. The pro baseline was rerun on the same code so the numbers compare.

| Verify/judge model                              | Passed | Ideal | Confidently wrong | Median per case | Worst case | Cost for 34 cases |
| ----------------------------------------------- | ------ | ----- | ----------------- | --------------- | ---------- | ----------------- |
| `deepseek/deepseek-v4-pro` (old preset)         | 32     | 26    | 0 of 21           | 82 s            | 413 s      | $0.478            |
| `anthropic/claude-haiku-5.5`                    | 34     | 24    | 0 of 18           | 26 s            | 101 s      | $0.078            |
| `deepseek/deepseek-v4-flash`                    | 33     | 26    | 0 of 21           | 25 s            | 57 s       | $0.045            |
| `google/gemini-3.5-flash-lite` (via OpenRouter) | 33     | 28    | **1 of 23**       | 18 s            | 45 s       | $0.113            |

The gemini wrong verdict was a real bug, not a weak model: a passage about 2021 was read as contradicting a claim about 2023, because the evidence prompt told the model that "a different year" means `contradicts`. That was fixed (prompt plus a code guard that rejects passages naming only other years). The two front-runners were then rerun on the fixed code:

| After the fix                | Passed | Ideal | Confidently wrong | Median | Worst | Cost   |
| ---------------------------- | ------ | ----- | ----------------- | ------ | ----- | ------ |
| `anthropic/claude-haiku-5.5` | 34     | 26    | 0 of 20           | 23 s   | 69 s  | $0.083 |
| `deepseek/deepseek-v4-flash` | 34     | 23    | 0 of 17           | 32 s   | 144 s | $0.055 |

Ideal counts move by about three between runs of the same model (haiku 24 then 26, flash 26 then 23), so differences of that size are noise. The reliable differences are speed, cost and the absence of wrong decisive verdicts.

## Decision

- **OpenRouter verify and judge: `anthropic/claude-haiku-5.5`** (your choice, 2026-12-03). Over two runs it gave 0 confidently wrong verdicts out of 38, a worst case of 101 s against 413 s for pro, and costs about a sixth. `deepseek-v4-pro` stays available by passing `--models verify=deepseek/deepseek-v4-pro,judge=deepseek/deepseek-v4-pro` or by setting it in the settings page later. Extract stays `openai/gpt-5-nano`.
- **Gemini preset:** unchanged (flash-lite for all roles, free tier).
- **Language call on very short texts:** gpt-5-nano called the greeting "Hallo, schön dass ihr da seid!" English about 10% of the time. A deterministic stopword cross-check (`packages/core/src/language.ts`) now overrules the model when it is clearly one-sided.
- **Still not measured:** strong Gemini models (not usable on the free key).
- Spent so far on the $5 eval budget: about $1.8 (OpenRouter), plus the Tavily credits.

## Neutrality variance (claude-haiku-5.5 as judge, 2026-12-03)

The neutrality grade is the one LLM-judged score, so its run-to-run spread was measured: the same text, 5 to 8 runs each.

| Case                                                 | Scores                         | Spread (stdev) |
| ---------------------------------------------------- | ------------------------------ | -------------- |
| `de-neutral-news` (neutral wording)                  | 100, 100, 100, 100, 100        | 0.0            |
| `de-mid-slanted` (one loaded verb, both sides named) | 68, 72, 68, 72, 72, 72, 72, 72 | 1.7            |
| `de-loaded-language` (heavy loaded wording)          | 12, 15, 12, 15, 18             | 2.2            |

All three stay within their expected bands (80+, 40 to 85, under 60) with a spread of about two points, far below the 68 / 65 / 20 swing seen earlier in development with the old rubric, model and an unanchored sentence. The sample is three cases; more mid-range texts would give a better picture.

## Full eval on the final code (claude-haiku-5.5)

35 cases: 35 passed, 27 ideal, 0 confidently wrong out of 20 decisive verdicts, median 24 s, worst case 59 s, $0.08.
