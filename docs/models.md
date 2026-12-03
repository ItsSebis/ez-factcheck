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

## Decision

- Keep the current defaults (OpenRouter: gpt-5-nano + deepseek-v4-pro; Gemini: flash-lite for all roles). The evals do not show a safety reason to change either.
- The speed gap (about 50 s against about 4 s per check) is large enough that a faster verify model on OpenRouter is worth testing next. Try it with `pnpm eval --models verify=<id>,judge=<id>`, within the remaining budget, before changing the preset.
