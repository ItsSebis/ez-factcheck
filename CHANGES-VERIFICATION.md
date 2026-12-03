# Changelog: verification pass of 2026-12-03

Everything changed during the pass that checked `config/sources.yaml` and the golden eval expectations against live web pages, plus the follow-up on the `misleading` verdict. Commits: `c0729b2` (sources and golden facts), then the prompt fix below. Details and the full list of unchecked items are also in `docs/sources-verification.md`.

How it was checked: every `evidence` URL and every domain homepage was fetched with real web requests, and every factual golden expectation was searched and fetched again from official pages (Destatis, Bundesagentur für Arbeit, BMAS, Bundesregierung, gesetze-im-internet.de, WHO, UNFCCC and others). Nothing was taken from memory. Several sites refuse automated requests, so part of the list could not be confirmed (see section 3).

## 1. `config/sources.yaml` (version `2026-12-02-draft1` to `2026-12-03-draft2`)

### Fixed

| Entry                         | Problem found                                                  | Change                                                                                                                                |
| ----------------------------- | -------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| destatis.de                   | Evidence URL returned 404                                      | `https://www.destatis.de/DE/Ueber-uns/Aufgaben/_inhalt.html` (200, states the statutory mandate)                                      |
| rki.de                        | Evidence URL returned 404                                      | `https://www.rki.de/EN/Home/home_node.html` (200)                                                                                     |
| bundesverfassungsgericht.de   | Evidence URL was a 301 to a different path                     | `https://www.bundesverfassungsgericht.de/EN/Home/home_node.html` (200)                                                                |
| arbeitsagentur.de             | Evidence URL returned 404                                      | `https://statistik.arbeitsagentur.de/` (200, "© Bundesagentur für Arbeit")                                                            |
| nih.gov                       | PubMed "about" page does not say PubMed is peer-reviewed       | Rationale reworded: PubMed is an index, not a peer-review stamp, so judge the underlying article. **Tier kept at 1 (your decision).** |
| wikipedia.org                 | Cited guideline page does not say "anyone can edit"            | Evidence now `https://en.wikipedia.org/wiki/Wikipedia:About`, which does                                                              |
| apnews.com                    | Rationale claimed IFCN status that could not be confirmed      | IFCN claim removed from the rationale                                                                                                 |
| bundestag.de                  | Evidence page (a stub) mentions no documents or votes          | Rationale reworded to what the site shows                                                                                             |
| correctiv.org                 | Evidence was the IFCN directory, which cannot be read by tools | Now CORRECTIV's own FAQ, which states IFCN and EFCSN certification                                                                    |
| fullfact.org                  | Same                                                           | Now Full Fact's own page: "We are verified signatories of the code"                                                                   |
| anonymousnews.org (blocklist) | Evidence was a section index that never names the site         | Now the CORRECTIV investigation of 16 March 2026 (pro-Russian, far-right, spreads disinformation); rationale reworded to match        |
| infowars.com (blocklist)      | Site went offline on 30 April 2026 (per Wikipedia)             | Noted in the rationale; entry kept so archived links stay blocked                                                                     |
| rt.com (blocklist)            | rt.com and de.rt.com now redirect to other domains             | Added `rt-english.com` and `de-rt.com`                                                                                                |
| sputniknews.com (blocklist)   | Redirects to `sputnikglobe.com`                                | Added `sputnikglobe.com`                                                                                                              |

No entry was removed. The header comment in the file now points to `docs/sources-verification.md` instead of saying the links were unverified.

### Confirmed (no change needed)

bundesrat.de, bundesgerichtshof.de, bundesregierung.de, gesetze-im-internet.de (the bare domain does not resolve, but real URLs use `www.`), dwd.de, who.int, worldbank.org, cdc.gov, naturalnews.com, umweltbundesamt.de, europa.eu, bundesbank.de, imf.org (domains correct; the last four have evidence pages that support the rationale only loosely, see section 3).

## 2. Golden eval expectations (`evals/golden/`)

**No factual expectation was wrong.** Each case now has a note "Verified 2026-12-03" with the figure and where it came from.

| Fact                           | Verified value                                                                                                                                                         |
| ------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Bundesverfassungsgericht seat  | Karlsruhe (court address Schlossbezirk 3, 76131 Karlsruhe)                                                                                                             |
| Grundgesetz                    | Signed 23 May 1949, in force at the end of that day (Art. 145 GG). Not 1990.                                                                                           |
| Bundestag election             | Sunday, 23 February 2025                                                                                                                                               |
| Berlin                         | Art. 22 GG: "Die Hauptstadt der Bundesrepublik Deutschland ist Berlin."                                                                                                |
| EU member states               | 27 country pages on europa.eu, latest accession Croatia (2013)                                                                                                         |
| Population                     | 83.3 million (Destatis, reference date 30 June 2026), so "over 100 million" is false                                                                                   |
| Arbeitslosenquote 2019 to 2023 | 5.0, 5.9, 5.7, 5.3, 5.7 percent (all civilian labour force, BA data via Destatis). The sibling series based on dependent civilians is higher: 5.5, 6.5, 6.3, 5.8, 6.2. |
| Mindestlohn                    | 12.41 euro (2024), 12.82 (2025), 13.90 (since 1 January 2026)                                                                                                          |
| WHO                            | Geneva headquarters; pandemic declared 11 March 2020                                                                                                                   |
| Paris Agreement                | Adopted 12 December 2015 (COP21)                                                                                                                                       |
| IPCC AR6 Synthesis Report      | Released 20 March 2023                                                                                                                                                 |
| COVID vaccine microchip claim  | Debunked by FactCheck.org (2020) and Full Fact                                                                                                                         |

The only change to an expectation: `de-ref-timeless` ("Berlin liegt in Deutschland") now accepts a `refPeriod` of none or `"present"`, because gpt-5-nano reasonably labels a present-tense timeless fact as "present". To support that, the eval case schema accepts an array of acceptable `refPeriod` values.

Weakest evidence behind the confirmations: the EU member count (inferred from the number of country pages), the Karlsruhe seat (only the court address), the IPCC wording (ipcc.ch refused fetches; UN News was read instead) and the microchip claim (Reuters, AP and Snopes pages could not be fetched).

## 3. What could not be verified

- **Blocked, refused or login-walled for the fetch tool:** oecd.org, un.org, ipcc.ch, science.org, thelancet.com, bmj.com, cochranelibrary.com, nature.com (login redirect), britannica.com, tagesschau.de, deutschlandfunk.de, zeit.de, sueddeutsche.de, faz.net, spiegel.de, bbc.com, theguardian.com, ap.org. The domains are very likely right, but the evidence pages were not read. For the five journals, the claim that peer review covers research articles only is unconfirmed.
- **IFCN status** of AFP Faktencheck, Snopes, PolitiFact and FactCheck.org. The IFCN directory is rendered by JavaScript ("Loading..."), and PolitiFact's home page and FactCheck.org's about page do not mention IFCN. AFP and Snopes pages could not be fetched. (CORRECTIV and Full Fact state it on their own pages.) Open the directory in a browser to confirm.
- **Reuters and dpa** IFCN status was not checked. The Reuters evidence page (Trust Principles) resolves and describes editorial standards, which is all the rationale claims.
- **The EU sanctions regulation** cited for rt.com and sputniknews.com: EUR-Lex returned an empty page to automated requests. Search results from the Commission's FAQ, the Council of Europe and the Irish regulator say Regulation 2022/350 bans RT (including RT Germany) and Sputnik, but I did not read the regulation text itself.
- **dip.bundestag.de** (named in the bundestag.de rationale) is JavaScript-only and could not be read.
- **Loosely supported rationales:** bundesbank.de, umweltbundesamt.de, imf.org (evidence page says nothing about its data or forecasts) and europa.eu (page does not name Eurostat or EUR-Lex). The domains are right; the wording goes beyond the page.

## 4. The wrong verdicts on the 2020-2022 unemployment case

The claim "From 2020 to 2022 the unemployment rate in Germany was above 5 percent in every year" is true on both published series (5.9, 5.7, 5.3). Investigating why OpenRouter said `misleading` turned up **two real bugs, not a wrong expectation**. The verdict came out wrong in two different ways across runs: `misleading` in the first eval run, and `false` in a rerun after the first fix.

### Bug 1: partial coverage became `misleading` (prompt, fixed)

The evidence step received a source covering only one year (a later run's judge warning said: the evidence names only the 2021 rate, nothing about 2020 or 2022). Two prompt rules let that through as a decisive verdict:

1. `evidence.md` defined `mixed` to include "a different ... period", so a one-year excerpt could be labelled `mixed` with "only covers 2021" as the missing context. `decide.ts` then correctly turned one Tier-1 `mixed` source with a named missing context into `misleading`.
2. `judge.md` accepted `misleading` when the passages "support the stated missing context", and incomplete coverage satisfies that.

Fix (prompts only; `decide.ts` was right and is unchanged):

- `evidence.md`: `supports` requires that the excerpt ALONE covers the whole claim (all years, places or items); partial coverage is `irrelevant`. `mixed` is only for context that changes the meaning (different baseline or definition, selective framing), explicitly not for an incomplete excerpt.
- `judge.md`: `true` must cover everything the claim spans; `misleading` is not allowed for passages that merely cover part of the claim.
- `prompts.test.ts` pins those rules.

### Bug 2: a quote spliced across two tables gave a wrong `false` (code, fixed)

After the prompt fix, one of four reruns gave `false` ("contradicts", cited from a Bundesagentur PDF). The cited quote was:

> Eckwerte des Arbeitsmarktes - Jahreszahlen - Deutschland 2018 bis 2022 ... Arbeitslosenquoten bezogen auf - alle zivilen Erwerbspersonen insgesamt 4,8 4,7 5,6 5,4 5,0

I fetched the same PDF text through the same Tavily call. The header "Deutschland 2018 bis 2022" is the first table in the document. The numbers `4,8 4,7 5,6 5,4 5,0` belong to a later table headed "Eckwerte ... **Westdeutschland** 2018 bis 2022" (West Germany only; 2022 is 5.0, which is not "above 5"). The evidence excerpt is Tavily's snippet, which separates non-adjacent chunks with `...`. The model copied across that separator, and `verifyPassage` accepted the quote because every fragment occurs on the page in order. So the "verbatim" check passed on text that was never adjacent, and the judge (which sees only the quote) could not tell.

Fix (code):

- `verbatim.ts`: `verifyPassage` takes a `maxGapChars` option. With it, an elided quote is rejected as `spliced` when more than 300 characters lie between fragments, or when the source itself has a break marker (`...`, `[...]`, `…`) between them. It tries every occurrence of a fragment, so a quote is not rejected just because the first match is far away.
- `pipeline/evidence.ts`: evidence quotes use that limit (`EVIDENCE_MAX_GAP_CHARS = 300`). A new diagnostics reason `spliced` shows up in `claim_diagnostics`.
- Tests: five new unit tests in `verbatim.test.ts` (including the two-table shape and the chunk-separator case) and one pipeline regression test in `run-check.test.ts`. 218 core tests pass.
- The default behaviour of `verifyPassage` without the option is unchanged, so existing callers are unaffected.

### Result after both fixes

Four live runs of this case on OpenRouter: all four ended `unverifiable`, none produced a wrong decisive verdict (0 `misleading`, 0 `false`). Two of the four ended with a 180 s timeout ("technical problem"), one was downgraded by the judge (the passage lists numbers without years), and one found no usable source (sources judged `irrelevant` or `not_verbatim`). So the wrong verdicts did not recur, but the case also never reached the ideal `true`. Four runs is a small sample: it shows the fix removed the failure mode seen so far, not that the case is solved. The multi-year claim needs one source that covers all three years, which retrieval rarely returns, and the slow evidence step makes it worse.

### Other things this investigation showed

- The eval runner now records each claim's explanation and cited sources (passage, publisher, tier, stance, URL), so this kind of question can be answered from the results file. Before, only the verdict was saved, which is why the first `misleading` could not be inspected afterwards.
- The deepseek evidence step is slow on this case: single calls took 3 to 5 minutes and some runs ended `unverifiable` with a 180 s timeout. That is a latency problem, not a correctness one, and it is why the case often ends `unverifiable`.

## 5. Follow-ups found by the model comparison and the neutrality run (after the verification pass)

These are not part of the source and fact verification above, but they were found by the same evals and are recorded here so nothing is lost.

- **Passage about another year read as a contradiction (fixed).** gemini-3.5-flash-lite gave `false` for "Arbeitslosenquote 2023 lag bei 5,7 Prozent" from a passage saying "im Jahr 2021 bei 5,7 Prozent". The evidence prompt told the model that "a different number, year, place or definition" means `contradicts`. Now: a different year or place is `irrelevant`. A code guard (`coversClaimPeriod`, rejection reason `other_period`) rejects passages that name only years outside the claim's years or range. Commit `b447cff`.
- **A claim with an unnamed referent got `true` from unrelated sources (fixed).** In the mid-range neutrality case, "Die Opposition kritisierte das Vorgehen scharf." (no law, date or event named) was `true` in 2 of 6 runs, "confirmed" by Bundestag articles from 2012 (custody law) and 1982 (Kohl on Schmidt). Three layers failed together, so three prompts changed: `segment.md` (a claim that depends on an unnamed law, measure or time is not checkable), `evidence.md` (the excerpt must be about the same specific subject; generic similar-sounding statements are `irrelevant`) and `judge.md` (false if the claim is too unspecific or the passage may be about a different case). After the fix: 8 of 8 runs ideal, no decisive verdicts. A regression test pins the prompt rules; the live case `de-mid-slanted` is the end-to-end check.
- **Search queries returned as JSON-array text (fixed).** The extract model sometimes gave `["Opposition","Vorgehen"]` as the query string. `normalizeQuery` now joins the array and strips stray quotes and commas. Unit-tested.
- **OpenRouter preset switched** to `anthropic/claude-haiku-5.5` for verify and judge (your choice); see `docs/models.md`.
- **Neutrality variance measured:** stable, spread about 2 points (table in `docs/models.md`).
- **Added golden case** `de-mid-slanted` (now 35 cases).
- **Language detection on very short texts (fixed).** gpt-5-nano called the greeting "Hallo, schön dass ihr da seid!" English in about 4 of 40 direct calls (10%); an earlier 20-sample probe missed it, which is why the eval failed `de-smalltalk` only in 2 of 7 runs (not "most", as first reported). The language decides the language of every explanation. New `packages/core/src/language.ts` (`detectLanguage`): a stopword and umlaut count that overrules the model only when clearly one-sided (at least two hits and three times the other language), and also rescues an "other" answer when the text is clearly German or English. It abstains on short factual sentences with few function words, so the model's answer stands there. Tests: unit tests, two pipeline tests, and a golden-set test that the detector never contradicts any case's labelled language. Live: `de-smalltalk` 12 of 12.
