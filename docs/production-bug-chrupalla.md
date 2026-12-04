# Production bug report: Bundestag speech (Chrupalla, 25 Nov 2026)

Reported 2026-12-04 from a real run on facts.sebis.net (extract `openai/gpt-5-nano`, verify and judge `anthropic/claude-haiku-5.5`, cost $0.029). Result: 12 claims, "14 detected statements could not be matched to the text", three claims "not checked because of a technical problem", and two decisive verdicts that were wrong (c2 false, c8 true).

Reproduction: the speech text (5403 characters, copied from the plenary transcript) was run through segmentation with the real model (`evals/src/probe-segment.ts`), and the whole check was run locally and against the live site with a Brave key. The live Workers run is the one that showed the network error.

## 1. Data loss: 14 statements dropped at "locate"

**Cause (reproduced).** Parliament transcripts keep syllable hyphens at line breaks ("Regie-\nrungskoalition", "Neuver-\nschuldung"). The model has to return an exact copy of the text. It cannot: it either drops the line break but keeps the hyphen ("Regie-rungskoalition"), writes a space ("Ber- lin"), repairs the word ("Regierungskoalition"), or writes the break as the two characters `\n`. `locateQuote` only tolerated whitespace and quote/dash style, so every statement that crossed a line break with a hyphenated word was dropped. In this speech that was 14 of ~26 statements, all with that cause (a probe run showed the same on a local run).

**Fix (`packages/core/src/pipeline/locate.ts`).** After the exact match, three more passes, each mapping back to offsets in the _original_ text (offsets are still never taken from the model):

1. fold both sides: lowercase-insensitive, whitespace collapsed, line-break hyphens inside a word removed (a hyphen before a line break or directly between lowercase letters; a list hyphen such as "Bürger- und Bürgerinnen" and real compounds such as "E-Mail-Gebühren" stay); a literal `\n` in the quote counts as a line break;
2. the same without any whitespace, for quotes of 12+ letters ("neuenPrunkbau");
3. for long quotes (8+ words): first and last 3 words as anchors, in order, within 1.6x the quote length + 80 characters (the model sometimes skips an interjection such as "(Beifall bei der AfD)").

Tests: `untrusted.test.ts` (hyphenation whole and half repaired, list hyphens, case drift, lost spaces, literal `\n`, interjection).

**Result on the real speech** (3 runs, real model): 14 not located → 0, 1 and 3 not located. The remaining ones are legitimate drops: the model paraphrased ("Kernetat" where the text says something else, "Länder" for "Ländern"). The exact output varies from run to run because the model does.

**Surfacing instead of only counting.** The limitation text now lists up to five dropped statements as the model quoted them, plus "(and N more)" (`explain.ts`, fed from `SegmentResult.unlocated`). A user can now see what is missing.

## 2. "Not checked because of a technical problem" (c9, c11, c12)

**Cause (partly reproduced, partly hypothesis).** On the live Workers deployment one claim in eleven failed with error kind `network`. It did not happen on Node with the same keys and text. The check runs claims in parallel and every claim makes several search and model calls. A Cloudflare Worker can hold only a small number of open outgoing connections (6 per invocation); the rest wait, and a connection that waits too long fails with a network error. **This is the most plausible cause but I could not confirm it without deploying**, which needs your tag. What I did confirm: the error was `network`, in one provider call, and the explanation said only "technical problem" with no provider and no reason.

**Fixes.**

- The limitation now names the causes by kind and provider: "3 claims not checked because of technical problems (network (brave) ×2, rate_limited (openrouter) ×1). Running the check again often helps." (`run-check.ts` `errorCauses`, `explain.ts`). Never a key.
- The network error message carries the runtime's own reason (e.g. "TypeError: fetch failed") (`providers/http.ts`).
- The warning event type now declares `provider`.
- On Workers all outgoing requests go through a cap of 5 at a time (`apps/api/src/limit-fetch.ts`, wired in `worker.ts`), which holds the slot until the body has been read. Unit tested for the cap, the result and slot release after a failure. **Not verified live.**

## 3. c2: "677,8 Milliarden" = false, citing bundestag.de dated before the vote

**Not a hallucination.** The page was fetched and the quoted passage exists verbatim on it (I fetched the real page). The "2026-11-21" is the page's first-publication metadata: bundestag.de updates its "Haushalt 2027" article in place (the vote on 27 Nov was added later), and the search provider reports the first date. So the source is real, the quote is real, and the verbatim check was right to pass.

**The real defect** is different: the claim was about the _Kernetat_ (core budget) and the source's 555.94 bn was for a different aggregate, adopted law versus draft, so the model compared unlike totals. Different runs gave true, false or unverifiable for the same claim.

**Fixes (prompts).** `evidence.md`: compare scope and aggregate (core vs total, draft vs adopted, gross vs net) as well as the number; a different or unprovable-same aggregate is `mixed` or `irrelevant`, never `contradicts`/`supports`. `published` must be the page's own date and `null` when the passage describes a later event. `judge.md`: the judge answers `supports_verdict: false` for different aggregates and for a source date earlier than the event the passage describes.

**Result on the real speech:** the budget claims now end "withdrawn after a second check" (the judge named the reason: core budget only, not the total, and 560.92 bn "refers to ..."), no confident false. I did not change code to hide dates; the judge now ignores such a date, and the displayed date is still the provider's.

## 4. c8: "Die Umfrage bezieht sich nicht nur auf den Osten, sondern auf Gesamtdeutschland" = true

**Cause.** Atomization lost the antecedent: "Die Umfrage" no longer says which survey. The search found an unrelated report (Deutschland-Monitor, 2,700 people) on the East; its passage said the survey covered all of Germany, and the verbatim check passed, because verbatim only proves the quote exists, not that it is about the claim.

**Fixes (prompts).** `segment.md`: a claim about "die Umfrage", "die Studie", "der Bericht", "diese Zahlen" etc. is checkable only if the text itself names it; otherwise `checkable: false`. `evidence.md`: a different survey, institute, sample or topic than the one the claim is about is `irrelevant`. `judge.md`: no basis to think a particular survey is the one meant.

**Result on the real speech:** the claim is still extracted (as "Die Umfrage bezieht sich auf Gesamtdeutschland.") but the judge withdraws the verdict: "Die Passage sagt selbst, dass nicht eindeutig hervorgeht, ob sich die Umfrage auf Gesamtdeutschland bezieht". The segmentation prompt rule alone did not make the model mark it uncheckable in this run: the safety net is the evidence/judge layer.

## Also found: "Die Analyse der Meinungen ist fehlgeschlagen."

Reproduced: 16–25 opinions in one request, with four fields each, came back cut off ("not parseable JSON"), so the whole analysis was lost. Now opinions are analysed in batches of 6 (`analysis.ts`); a failed batch loses only its own opinions, and nothing is hidden if every batch fails (the error is rethrown so a bad key still shows). Tests in `analysis.test.ts`.

## Does the golden set need harder, longer, more rhetorical real speeches? Yes.

The golden set is short, clean, one- or two-sentence texts. None of the four failures can occur there: no line breaks inside words, no antecedents ("die Umfrage"), no mixed aggregates, no 5000-character texts that exceed the claim cap and opinion limits. I added three cases to `evals/golden/edge-cases.json` from this speech (poll anaphora, core budget aggregate, Protokoll hyphenation) with deliberately loose expectations. They are **not yet run through the harness**: `evals/src/run.ts` is Tavily-only and the dev Tavily key is used up (the same checks were run for real through the app with Brave, see above).

What I recommend (not done, your call): add 3–5 full-length real speeches or debate excerpts (Protokoll text with hyphenation and interjections) as a separate, longer "robustness" set. For these the right checks are not verdicts but invariants: nothing dropped for locate reasons, no decisive verdict from an unlisted aggregate, errors named. Also make `run.ts` choose the search provider (Brave) so the set can run without Tavily.

## What was and was not verified

- Verified with the real model: segmentation of the whole speech (locate: 14 → 0–3 legitimately paraphrased), the opinion-analysis failure and its fix, and a full local check with Brave after the prompt changes (15 claims, no wrong decisive verdict, but also many claims ending "no source on the list found" and 5 withdrawn by the judge: more cautious, less coverage; the speech's local-news claims are not on the source list).
- Unit tests: locate, limitations, opinion batches, fetch limiter.
- **Not verified:** the network-error fix on Cloudflare Workers (needs a deploy), the new golden cases through `run.ts`, and whether the stricter prompts cost real-world coverage on the golden set (not rerun: Tavily key exhausted).

## Update: the network errors were Cloudflare's subrequest limit (found on the live site after v0.1.3)

The first hypothesis (too many simultaneous connections) was wrong. With the new error messages, the live site showed `Too many subrequests by single Worker invocation`: 5 to 7 of 15 claims failed in two live runs. A check makes about 100 outgoing calls; Workers allow 50 per invocation on the Free plan (1000 on Paid by default). The 5-at-a-time cap does not help with this and stays only as a harmless guard.

Fix: the Worker now counts outgoing requests per incoming request (AsyncLocalStorage, `nodejs_als` flag) against `WORKER_SUBREQUEST_LIMIT` (default 45, set in `wrangler.jsonc`; raise it on the Paid plan). Over the limit, a call fails with a new error kind `request_limit`, the run stops like a quota stop, keeps what it finished, and the limitations say so. Verified in a local Workers runtime (`wrangler dev`, limit 25): 13 claims stopped with the clear message. **Not yet verified on facts.sebis.net** (needs a tag). It does not make long checks complete on the Free plan; Workers Paid does.
