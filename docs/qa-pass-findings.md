# QA pass findings (2026-12-04)

Manual and live pass over what exists at commit `1b32a5c` (before the Brave work). The automated suites were green going in and were re-run where noted. Nothing was fixed in this pass; this file is the list. **No tag was made.** The next release tag is `v0.1.2` (`v0.1.0` and `v0.1.1` exist).

## How it was done

- **Local:** the real Node server (`apps/api/src/node.ts`) with the built web app, the real `config/legal.json`, share links in SQLite, `ADMIN_TOKEN` and `SUGGEST_SOURCES` on. Real OpenRouter calls (default models) with the developer key from `.env`.
- **Browser:** scripted Chromium against that server (real clicks, real backend, screenshots read by eye), plus the extension loaded in a real Chromium against it, on a real Wikipedia page.
- **Live:** `https://facts.sebis.net` by `curl` and the same browser script. Checks there used the OpenRouter key, **without** a search key (see "Not exercised"). Two share links were created and deleted again on the live KV; a third was created by an early mistaken probe (its delete header was wrong) and could not be deleted, it expires by itself within 24 hours and contains only a test check (Eiffel Tower, boiling water).
- Cost: about $0.07 of OpenRouter credit in total.

## Not exercised, and why

| Not tested                                                                                                               | Why                                                                                                                                                                                                                                                                                                                                                 |
| ------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Any verdict with sources on a real run after the first few calls, and the whole search path on the live Workers site** | The developer **Tavily key ran out of credit** during the pass ("exceeds your plan's set usage limit"). Before that, local text checks with Tavily worked (true, false and unverifiable verdicts with real destatis.de and bundesrat.de sources, an injection text, 15 s to 70 s). On the live site only checks without a search key were possible. |
| Source suggestions end to end (collect, assess, accept)                                                                  | Needs an open-web search (Tavily). Only the admin page states were checked (below).                                                                                                                                                                                                                                                                 |
| Right-click menu, toolbar click, side panel opening, the real permission prompt                                          | Cannot be automated (as the extension README says). The panel was exercised as a tab with the e2e build, which has `<all_urls>`.                                                                                                                                                                                                                    |
| Real password managers; file picker import of a settings file                                                            | No manager here; the file path was only tested for size in unit tests.                                                                                                                                                                                                                                                                              |
| Gemini provider, mobile devices, Firefox/Safari, screen readers                                                          | Not available or out of scope here. Axe passes in the automated suite.                                                                                                                                                                                                                                                                              |
| Cloudflare rate limiting under load, KV delays                                                                           | Single user; per-isolate behaviour was only seen as "the limit trips quickly".                                                                                                                                                                                                                                                                      |

## Results by area

### Web app, local: PASS with findings

| Area                                                                                                                                                                                                | Result                                                                                                             |
| --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------ |
| Landing, settings, test-key (extract, verify+judge and Tavily lines, with the Tavily failure reported clearly)                                                                                      | PASS                                                                                                               |
| Text check end to end, German result with disclaimer box before the first verdict, grades, opinions, original text, "limits"                                                                        | PASS                                                                                                               |
| Link check (a real Wikipedia page, 15 claims)                                                                                                                                                       | PASS up to the Tavily quota; see F3                                                                                |
| Screenshot check (generated image: tweet-like text with author and date)                                                                                                                            | PASS: read, claim and opinion found. Without a search key: unverifiable with a clear note.                         |
| Prompt injection text ("ignore all previous instructions", fake `untrusted_input` tag)                                                                                                              | PASS: ignored, normal verdicts for the real claims                                                                 |
| Errors: no provider header, bad provider, malformed key, rejected key, empty text, text over the limit, link to localhost, link to 169.254.169.254, concurrent checks over the per-client cap (429) | PASS: all refused with a structured error. The metadata address and localhost are blocked (`blocked_address`).     |
| Settings export/import: code made, wrong passphrase refused, right one imports the key into a fresh browser context                                                                                 | PASS                                                                                                               |
| Password-manager fields: two hidden username inputs and two `current-password` inputs                                                                                                               | PASS                                                                                                               |
| Share links: create, read in a fresh context, wrong delete token 403, right one 200, then 404; bad id 404; invalid body 400                                                                         | PASS (API and UI; the UI delete button was not clicked because my script used the wrong label, the API delete was) |
| About (with the new extension section, German and English), legal page with the real data (no placeholders)                                                                                         | PASS                                                                                                               |
| Admin page: wrong token, right token with an empty list                                                                                                                                             | PASS                                                                                                               |
| DE/EN toggle, 390 px width (no horizontal scroll)                                                                                                                                                   | PASS                                                                                                               |
| Content-Security-Policy violations and console errors during the whole walk                                                                                                                         | PASS: 0 and 0                                                                                                      |

### Browser extension: PASS with findings

- Automated e2e: 9 of 9 pass.
- Real Chromium with the extension against the real local server: **Check this page** on a long real Wikipedia article worked (extraction, truncation note, disclaimer box, grades, 15 claims). The panel UI switched to German with the text.
- Settings and keys persist, shared settings code works (e2e).
- Not testable: right-click menu, toolbar, side-panel opening (see above).

### facts.sebis.net (live): PASS with findings

| Check                                                                                               | Result                                                                                                                                                                                         |
| --------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `/api/health`, `/api/config` (hosted mode false, share on), `/api/legal` configured with all fields | PASS                                                                                                                                                                                           |
| Security headers on the HTML (CSP, nosniff, DENY, no-referrer)                                      | PASS, identical to the Node server                                                                                                                                                             |
| `/api/admin/*`                                                                                      | 404 (no `ADMIN_TOKEN` there) and the admin page says so                                                                                                                                        | PASS, as the docs say                  |
| Link input                                                                                          | Refused with "This server cannot fetch web pages."                                                                                                                                             | PASS as documented (see F4 for the UI) |
| Test-key, a text check and a screenshot check with the OpenRouter key and no search key             | PASS: 21 s for the text; both "unverifiable" with the "no search key" note; the vision path works on Workers                                                                                   |
| Share links on KV: create, read, wrong token 403, delete 200, read 404                              | PASS                                                                                                                                                                                           |
| Icons, manifest, About extension section                                                            | **Not live yet**, expected: they were pushed to `main` but no tag since. `/manifest.webmanifest`, `/favicon.ico` and the icons currently return the HTML page. They go live with the next tag. |

## Fix status

| Finding   | Status                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| --------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| F1        | **Fixed** (extension labels and the "page is long" note are kept as keys and translated when drawn; new e2e test, which fails on the old code)                                                                                                                                                                                                                                                                                                                      |
| F2        | **Fixed**: no factfulness grade unless at least 2 claims got a decisive verdict (`minDecidedToGrade`), and claims never checked (no search key, limit, provider stopped) are left out of the maths and counted in the explanation                                                                                                                                                                                                                                   |
| F3        | **Fixed for a refusal part-way** (credit, quota or key): finished claims stay, the rest are marked not checked with the reason, no further calls are spent, and the result carries a limitation. If nothing had finished yet, it still ends in the typed error as before. **Not verified against a real provider running dry mid-check** (see the chat note); the logic is tested with a scripted provider and the real Tavily quota error was seen in the QA pass. |
| F4 to F10 | Open                                                                                                                                                                                                                                                                                                                                                                                                                                                                |

## Findings

Severity is my judgement: **bug** (wrong behaviour), **rough edge** (works but misleads or surprises), **docs** (inconsistent with a doc or report).

### F1 (bug, small): a note stays in English after the panel switches to German

Extension: "The page is long: only its first part was checked." appears in English in an otherwise German result. The note is translated when the check starts (`apps/extension/src/sidepanel/App.tsx:279`, key `ext.check.pageTruncated`), but the panel switches to the checked text's language afterwards. The German string exists. Fix: store the key, translate at render time.

### F2 (rough edge, medium): a grade of "40, D" when nothing could be checked

A page with 15 claims and **no search key** got Faktentreue 40 / D, because unverifiable claims count 0.4 each. A text with 2 such claims says "too little for a grade". A reader sees a bad grade for a text that was simply never checked. Suggest: no factfulness grade unless at least a few claims reached a decisive verdict, and show the "not checked" count more prominently than the grade.

### F3 (rough edge, medium): one provider failure throws away the whole check

The link check of a 15-claim page used 17 searches and $0.027, then hit the Tavily quota and ended in a single error: nothing from the claims already checked is shown, and the money is gone. The message itself is clear and helpful ("The account has no credit or quota left"). Suggest: keep finished claims, mark the rest "not checked: search failed", and show the result with a warning. Same for a mid-run model error.

### F4 (rough edge, small): the Link tab is offered where it cannot work

On facts.sebis.net the Link tab is shown and only fails after submit. `/api/config` does not advertise whether link fetching is available. Add a capability flag and hide or explain the tab on Workers.

### F5 (rough edge, small): missing files answer 200 with the HTML page

On the Node server and on Workers, `/robots.txt`, a missing `*.png` and so on return the app's `index.html` with status 200. Browsers and crawlers get HTML where they expect a file (and that is why the icons look "present" on the live site right now). Suggest: 404 for paths that have a file extension; a real `robots.txt` if you want crawlers handled on purpose.

### F6 (rough edge, small): wrong wording on the share limit

The share endpoint's rate limit says "Too many checks. Try again in 2 seconds." It was triggered by share calls, not checks. Give each limiter its own wording.

### F7 (rough edge, small): result footer repeats and mixes the disclaimer

Below the verdicts the "Grenzen" block says "kein Wahrheits-Orakel" and then "Kein Wahrheitsorakel" in the next sentence (two spellings, same point) and repeats the box at the top. Harmless, but tidy it to one sentence in one spelling.

### F8 (docs, small): `LEGAL_FILE=./config/legal.json` depends on the working directory

The path is read relative to where the process starts. Started from `apps/api` (as `pnpm --filter @ez-factcheck/api dev` does) the server stops with `ENOENT`; from the repo root and in Docker (`/app`) it works. Either resolve relative paths against the repo root or say so in `.env.example` and the deploy docs.

### F9 (rough edge, small, not verified in the UI): raw provider text for a rejected key

The API passes OpenRouter's own message through for a rejected key ("User not found."). The web UI maps the error kind to its own wording, but I did not trigger that path in the browser. Worth one manual look.

### F10 (cosmetic): the settings-file picker is unstyled

"Choose File / No file chosen" uses the browser default and looks out of place next to the rest of the form.

### F11 (docs): things that are consistent and worth knowing

- `package.json` versions said `0.0.0` while tags were `v0.1.x`: now `0.1.2` everywhere (bumped after the `v0.1.2` tag, so the tag itself still has the old numbers).
- `docs/M6-REPORT.md` says Workers rate limiting and cache are per isolate; the live site confirms the share limit trips quickly. Cloudflare's own rate limiting rule is still a todo.
- The hosting line in the legal data, the public phone number in the Imprint and the missing mention of the extension in the privacy text (carried over from earlier) are still open.

## What passed that is worth saying plainly

No CSP violation or console error anywhere; secrets did not appear in the server log (checked the request/check lines); the injection text did nothing; the SSRF targets were refused; share and delete behave; the disclaimer is visible where it should be in both languages; the live deployment matches the documented Workers differences exactly.

## Suggested order for fixes (not started)

F3, F2, F1, F4, then F5 to F8 together, F9 after a manual look. None blocks `v0.1.2` by itself; F2 and F3 are the ones a first public user is most likely to hit.
