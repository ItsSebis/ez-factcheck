# Source list verification (2026-12-03)

Every `evidence` URL and domain homepage in `config/sources.yaml` was fetched with real web requests (no memory), and the golden eval facts were re-checked against live pages. The fetch tool is blocked by several sites, so some entries could not be checked. This file records what was and was not confirmed. Re-run it when entries change.

## Changed in `config/sources.yaml` (version `2026-12-03-draft2`)

| Entry                               | Problem found                                                                                                           | Change                                                                                                                                           |
| ----------------------------------- | ----------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| destatis.de                         | Evidence URL returned 404                                                                                               | Now `.../DE/Ueber-uns/Aufgaben/_inhalt.html` (200, states the statutory mandate)                                                                 |
| rki.de                              | Evidence URL returned 404                                                                                               | Now `.../EN/Home/home_node.html` (200)                                                                                                           |
| bundesverfassungsgericht.de         | Evidence URL was a 301 to a different path                                                                              | Now `.../EN/Home/home_node.html` (200)                                                                                                           |
| arbeitsagentur.de                   | Evidence URL returned 404                                                                                               | Now `https://statistik.arbeitsagentur.de/` (200, "© Bundesagentur für Arbeit")                                                                   |
| nih.gov                             | The PubMed page does not say PubMed is peer-reviewed                                                                    | Rationale reworded: it is an index, not a peer-review stamp                                                                                      |
| wikipedia.org                       | Cited guideline page does not say "anyone can edit"                                                                     | Evidence now `Wikipedia:About`, which does                                                                                                       |
| apnews.com                          | Rationale claimed IFCN status, which could not be confirmed                                                             | IFCN claim removed from the rationale                                                                                                            |
| bundestag.de                        | Evidence page (stub) did not mention documents or votes                                                                 | Rationale reworded to what the site shows                                                                                                        |
| correctiv.org                       | Evidence pointed at the unreadable IFCN directory                                                                       | Now CORRECTIV's own FAQ, which states IFCN and EFCSN certification                                                                               |
| fullfact.org                        | Same                                                                                                                    | Now Full Fact's own page: "We are verified signatories of the code"                                                                              |
| anonymousnews.org (blocklist)       | Evidence was a section index that never names the site                                                                  | Now the CORRECTIV investigation of 16 March 2026 (calls it pro-Russian, far-right and a spreader of disinformation); rationale reworded to match |
| infowars.com (blocklist)            | Site is offline since 30 April 2026 per Wikipedia                                                                       | Noted in rationale, entry kept                                                                                                                   |
| rt.com, sputniknews.com (blocklist) | Both domains now redirect (rt.com to `rt-english.com`, de.rt.com to `de-rt.com`, sputniknews.com to `sputnikglobe.com`) | Added those three redirect targets to the blocklist                                                                                              |

No entry was removed.

## Confirmed by a fetch

Domain and rationale: bundesrat.de, bundesgerichtshof.de, bundesregierung.de, gesetze-im-internet.de (the bare domain does not resolve, but real URLs use `www.`), dwd.de, who.int, worldbank.org, cdc.gov, naturalnews.com, infowars.com (via Wikipedia), umweltbundesamt.de, europa.eu (domain correct, evidence page is general), and the DE/EU/US institution domains listed above.

## Could not be verified

- **Blocked or refused by the fetch tool (403, login redirect or host refused):** oecd.org, un.org, ipcc.ch, science.org, thelancet.com, bmj.com, cochranelibrary.com, nature.com (redirects to a login), britannica.com, and the press and broadcasters tagesschau.de, deutschlandfunk.de, zeit.de, sueddeutsche.de, faz.net, spiegel.de, bbc.com, theguardian.com, ap.org. These domains are well known and almost certainly right, but the evidence pages were not read. For the five journals, the claim that peer review covers research articles only is unconfirmed.
- **IFCN signatory status** for AFP Faktencheck, Snopes, PolitiFact and FactCheck.org. The IFCN directory is rendered by JavaScript and shows only "Loading...", and these outlets' own pages that could be read (PolitiFact home, FactCheck.org about) do not mention IFCN. CORRECTIV and Full Fact do state it themselves. Open the directory in a browser to confirm the rest.
- **Reuters** evidence (Trust Principles) resolves and describes editorial standards, which is what the rationale claims. IFCN status for Reuters and dpa was not checked.
- **EU sanctions regulation** (rt.com, sputniknews.com): EUR-Lex returned an empty page to automated requests, so the regulation text was not read. Search results from the Commission's FAQ, the Council of Europe and the Irish regulator say Regulation 2022/350 bans RT (incl. RT Germany) and Sputnik, but those are secondary.
- **dip.bundestag.de** (named in the bundestag.de rationale) is JavaScript-only and could not be read.
- **Loosely supported rationales:** bundesbank.de, umweltbundesamt.de, imf.org (evidence page does not mention its data or forecasts) and europa.eu (page does not name Eurostat or EUR-Lex). The domains are right; the wording goes beyond what the page says.
- **Tier question for you:** nih.gov is Tier 1 because it hosts PubMed, but a PubMed entry is not by itself a peer-reviewed article. Whether to keep it at Tier 1 is a policy call.

## Golden eval expectations

All factual expectations were confirmed; none had to be corrected. Each case now has a "Verified 2026-12-03" note with the figure and source domain.

- Arbeitslosenquote 2019 to 2023: 5.0, 5.9, 5.7, 5.3, 5.7 percent (all civilian labour force, BA data via Destatis). A sibling series (dependent civilians) is higher, 6.2 for 2023, which matters for the `misleading` verdict one model gave on the 2020 to 2022 case.
- Mindestlohn: 12.41 euro (2024), 12.82 (2025), 13.90 (since 1 Jan 2026).
- Bundestagswahl 23 February 2025; Grundgesetz of 23 May 1949, in force at the end of that day; Berlin as capital (Art. 22 GG); Karlsruhe address; 27 EU country pages; population 83.3 million.
- WHO pandemic declaration 11 March 2020; Paris Agreement 12 December 2015; IPCC AR6 Synthesis Report 20 March 2023.
- Weakest evidence: the EU member count (inferred from the number of country pages), the Karlsruhe seat (court address, no "Sitz" sentence), the IPCC wording (ipcc.ch refused fetches; only UN News was read) and the microchip claim (FactCheck.org and Full Fact read; Reuters, AP and Snopes pages not fetchable).
- One expectation was loosened: the timeless case `de-ref-timeless` now accepts a `refPeriod` of none or "present", because a present-tense timeless fact is harmless either way.
