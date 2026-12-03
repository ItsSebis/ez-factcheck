# Decision models and frameworks: research for `decide.ts`

Researched 2026-12-03. Research only: `decide.ts` is unchanged.

**Question.** Is there an existing decision model, framework or DSL we should adopt for the verdict decision table (`packages/core/src/decide.ts`, PLAN.md section 4 step 5) or for the wider pipeline decisions? Our constraints (PLAN.md sections 2, 4 and 6): the verdict comes from **code**, not from a model; it is a pure function that is unit-tested heavily with no API calls; it has to run on Cloudflare Workers and Node; users bring their own keys (OpenRouter, Gemini, ...).

**How this was checked.** The vendor docs were read directly. Search results disagreed on dates, versions and prices, and several third-party "what is X" pages looked like SEO content, so only statements from the vendors' own pages are used below. Anything a page did not state is marked "not stated".

## Summary

| Candidate               | What it is                                                                  | Verified status                                         | Fit for `decide.ts`                                          | Recommendation                                 |
| ----------------------- | --------------------------------------------------------------------------- | ------------------------------------------------------- | ------------------------------------------------------------ | ---------------------------------------------- |
| OpenAI Decisions API    | Hosted LLM endpoint that returns typed answers (probability, choice, score) | Exists. Official docs say generally available           | Poor as a replacement, possible as an optional classifier    | Skip for `decide.ts`; revisit for triage later |
| TypeSafe Jev            | Hosted model that returns typed answers with probabilities (same idea)      | Exists. GA or early access not stated on the pages read | Same as above                                                | Skip for `decide.ts`; partially adopt ideas    |
| `inanna-malick/jev-dsl` | Haskell client DSL for Jev                                                  | Third-party alpha repo                                  | Not applicable (Haskell)                                     | Skip                                           |
| GoRules ZEN Engine      | Rust rules engine, decision tables as JSON (JDM)                            | Exists, MIT                                             | Weak: cross-row logic needs code; Workers support not stated | Skip                                           |
| json-rules-engine       | JSON condition trees                                                        | Exists, ISC                                             | Weak: no decision tables; our rules are not flat conditions  | Skip                                           |
| XState                  | State machines in code                                                      | Exists                                                  | Wrong shape (we have a pure function, not a state machine)   | Skip                                           |

**Recommendation: skip all of them for `decide.ts`; partially adopt two ideas** (see the end).

## 1. OpenAI Decisions API

Source: <https://developers.openai.com/api/docs/guides/decisions> (OpenAI's own docs; no last-updated date shown).

- **What it is:** `POST /v1/decisions`. You send `input` (text, images, JSON, or a message and tool-call history) and up to 400 `questions` (minimum 1). You get back typed answers: `predicate` (probability 0 to 1), `choice` (a pick from a fixed list, with probabilities and a confidence), `score` (2 to 10 ordered levels, a probability-weighted score and a confidence). Answers can also be a `refusal`.
- **Status:** "now generally available" per the docs (earlier in public beta). Some third-party posts still describe a limited preview; the docs are the better source.
- **Models:** "Currently, only `gpt-6-luna` is supported."
- **Price (docs):** $0.10 per 1M uncached input tokens; output tokens are not charged; regional processing premiums apply.
- **Not stated:** determinism (no seed or temperature mentioned), rate limits, input size limit, web search. It is classify-only: "your application runs any actions those answers select."
- **Data:** Zero Data Retention and HIPAA use for eligible customers.

**Fit.**

- It replaces the _LLM judgement_, not the _decision table_. Its answers are probabilities from a hosted model, so they are not reproducible and cannot be unit-tested without calls. PLAN.md requires the verdict to be a pure function of verified evidence.
- It cannot do our hardest LLM step. The evidence step must return a **verbatim passage** that the code then verifies against the page text; a choice or probability answer cannot carry a quote.
- It would break BYOK. It runs only on OpenAI with one model, while our users bring OpenRouter or Gemini keys.
- Where it could help: cheap, fast classification such as check-worthiness triage or stance per source ("supports / contradicts / mixed / irrelevant"). The "10x faster" claim is OpenAI's, and I did not measure it. Our slow step is evidence extraction, which Decisions cannot do.

**Pros:** typed, schema-free answers; fast and cheap by OpenAI's numbers; probabilities and confidence for free.
**Cons:** single vendor, single model; not stated as deterministic; no quote extraction; conflicts with BYOK.

## 2. TypeSafe Jev

Sources: <https://docs.typesafe.ai/introduction> and sub-pages (quickstart, noul, confidence, system-one concept). Pricing, rate-limit, legal and changelog pages were **not** read.

- **What it is:** a hosted model ("the first System One model") that returns typed answers instead of text. `POST https://api.typesafe.ai/v1/systemone` with a `state` and a map of `questions`; four primitives: `choice`, `score`, `noul` (a yes/no probability) and `box` (image regions). Questions in one request are evaluated independently, in parallel; the docs recommend atomic questions combined in code.
- **SDKs:** TypeScript (`@typesafe-ai/sdk`, Node 22+; Workers support not stated), Python, a LangChain integration.
- **Calibration claim:** the docs say the models are "trained for calibrated decisions" and add that this "does not guarantee that an individual answer is correct". The `confidence` field is a fixed formula over the probabilities, not a measured error rate. No numbers are given on the pages read.
- **Not stated on the pages read:** availability (GA, early access, waitlist), price, rate limits, license and terms, determinism, self-hosting. Example responses show `jev-1.14.0` and say values "can change between Jev releases". A model release changing outputs is exactly what a golden-tested verdict cannot absorb.
- **`jev-dsl`** (<https://github.com/inanna-malick/jev-dsl>): a Haskell client by an individual author, "early alpha, 0.2.0.0", 8 stars, MIT. Not an official TypeSafe project as far as the page says, and it is Haskell. Irrelevant to our TypeScript stack.

**Fit.** Same verdict as for OpenAI Decisions: a hosted classifier, not a decision table. Extra problems: unverified terms and price, no stated Workers support, and one more vendor key for users to bring.

**Pros:** clean typed-answer model; the "atomic questions, combine in code" advice matches our design.
**Cons:** closed hosted model; terms, price and availability not verified; outputs can shift between releases; cannot extract verbatim quotes.

## 3. Rules engines and state machines (checked for completeness)

Sources: the project pages for GoRules ZEN, json-rules-engine and XState docs (the XState GitHub URL returned 404, so only stately.ai/docs was read).

- **GoRules ZEN Engine** (<https://github.com/gorules/zen>): MIT; Rust with Node bindings; decision tables, expressions and switches stored as JSON (JDM) and edited in a visual editor. A `wasm32 (WASI)` target is listed for Node.js; Cloudflare Workers support and TypeScript typings are **not stated**.
- **json-rules-engine** (<https://github.com/CacheControl/json-rules-engine>): ISC; JSON `all`/`any` condition trees with events; "runs in node and browser", no `eval`. No decision-table concept; TypeScript typings and Workers support not stated.
- **XState**: state machines expressed in code. Our verdict logic has no states or transitions; it maps an evidence list to one verdict.

**Fit.** Our table is not a flat set of independent rows. It needs: tier precedence with a `contested` flag, "independent origin" counting (`originKey`), recency, and "misleading needs a named missing context". These are computations over the whole evidence list, not column conditions. In a JSON engine each would become a custom function, so we would keep the code anyway and add a runtime dependency, a second place where the rules live, and weaker type checking. A rules engine would help if non-developers had to edit the decision rules; PLAN.md only makes the _sources list_ community-editable, not the decision table.

**Pros:** editable rules without code; ZEN has a decision-table editor.
**Cons:** dependency and bundle size on Workers (unverified); loses compile-time types; logic split between JSON and custom code; our tests already express the table directly.

## Recommendation

**Skip all of them for `decide.ts`.** It already is what these tools try to provide: deterministic, typed, pure, and tested without calls. The two hosted classifiers answer a different question (an LLM's probability), which PLAN.md deliberately keeps _out_ of the verdict.

**Partially adopt two ideas, with no new dependency:**

1. **Probabilities for the model's stance calls.** Their typed-answer shape (a choice plus a probability or confidence) is a better interface than a bare label. We could ask the evidence step for a self-reported `confidence` per stance and let `decide.ts` ignore low-confidence stances. Do this only if the golden evals show stance errors are a real source of mistakes. Today they are not: 0 confidently wrong verdicts out of 19.
2. **Table-driven tests.** Express the `decide.ts` cases as a data table (rows of evidence input and expected verdict) so the decision table is readable in the tests, which is the real benefit of a decision-table format.

**Revisit later (not before M6):** an optional classifier adapter for cheap triage (check-worthiness, claim classification) if the cost or speed of that step matters. It would sit behind the same `LLMProvider` style interface, stay optional so BYOK keeps working, and be measured in the golden evals first. Before that, read the vendor terms, price and rate limits that this pass did not verify for Jev.

## Sources read

- OpenAI Decisions guide: <https://developers.openai.com/api/docs/guides/decisions>
- TypeSafe docs: <https://docs.typesafe.ai/introduction> (plus quickstart, noul, confidence and system-one pages)
- `jev-dsl`: <https://github.com/inanna-malick/jev-dsl>
- GoRules ZEN: <https://github.com/gorules/zen>
- json-rules-engine: <https://github.com/CacheControl/json-rules-engine>
- XState docs: <https://stately.ai/docs>
