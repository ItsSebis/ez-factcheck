# M5b report: source suggestions and admin review (2026-12-03)

Acceptance (PLAN.md): a mocked run with an unlisted domain produces a queue entry; the claim is still `unverifiable` (the domain is never cited); the entry carries no input text; the admin route returns 404/401 without the token; Accept produces a valid entry that `parseSourcePolicy` accepts.

**Status: met.** Each point is a test (`apps/api/src/suggest-route.test.ts`, plus a browser test). The assessment step works but its tier proposals are not reliable (see "Live check"); it is a hint, as designed.

## What was built

- **Collection** (off unless `SUGGEST_SOURCES=true`). The search is restricted to listed domains, so unlisted hits almost never come back by themselves. When a claim ends with no allow-listed page, the run does **one** open-web search (`discoverUnlisted`, a separate call path; a Tavily request without `include_domains`, no raw content) and sorts the hits with the policy. Listed and blocked hits are ignored. The rest is reduced to domain, page address (query string and fragment removed) and title, at most 5 per check. The function's result type has no snippet or content field, so nothing from it can reach the evidence step. It costs one extra search credit on the user's own search key, only when a claim found no listed source, and only when the operator turned it on.
- **Queue** (`packages/core/src/suggest/queue.ts`, behind the `Store` interface): domain, one example page, hit count (once per check), first and last seen, status, assessment. Capped (`SUGGEST_MAX_ENTRIES`, weakest pending entry goes first, decisions stay). Rejected, blocked and accepted domains are not suggested again. Domains the policy now lists or blocks are skipped. Memory by default, or `SUGGEST_DB_PATH` (SQLite).
- **Assessment** (`assess.ts`, `prompts/assess.md`): on demand from the admin page, using the **reviewer's own key** (the server holds no key). It fetches the example page and a few "about" pages through the SSRF-safe connector (same site only, redirects elsewhere are ignored), and a model rates neutrality, track record, transparency and primary or secondary nature, quoting the pages. Every quote is verified word for word against the page it names; unverified quotes are dropped and counted; a tier proposal needs verified quotes about at least two points, one of them ownership or editorial rules, otherwise it is "unclear". At most once per domain per `SUGGEST_ASSESS_TTL_DAYS`. The call uses `reasoningEffort: "low"`: uncapped it did not finish in over 280 s for three domains, capped it takes 9 to 15 s per domain.
- **Admin** (`/api/admin/*`, `#/admin` in the web app, not in the navigation): does not exist (404 like any unknown route) unless `ADMIN_TOKEN` (16+ characters) is set; then 401 without the right bearer token (constant-time comparison, every attempt rate-limited). List sorted by hit count; Assess; **Accept** (tier, region, rationale, evidence link) returns a draft `sources.yaml` entry; **Reject** (remembered); **Block** returns a blocklist draft. Drafts are validated with the real entry schema and parsed again together with the current `sources.yaml`, so duplicates and overlaps with the blocklist are refused. Nothing writes the file.
- **Tightened along the way:** `evidence` links in `sources.yaml` entries are now http(s) only (a `javascript:` evidence link was accepted by the old schema, found by a draft test).

## Proof

- **Core:** 459 tests (was 431). New: discovery in `run-check` (off by default; one search; none when a listed page was found; a failing discovery changes nothing; respects the search budget), `discoverUnlisted` (no domain filter, 5 domains, no snippet), queue (dedupe, listed and blocked skipped, rejected stays rejected, cap, 30 concurrent writers, stored fields are only public page data), drafts (valid YAML that the real parser accepts, bad tier, duplicates, blocklist overlap, `javascript:` evidence, YAML-special characters cannot add a second entry), assessment (verified quotes kept, invented quotes dropped, tier rules, hostile page text stays inside the untrusted block, unreadable site never calls the model, redirects to other sites ignored).
- **API:** 87 tests (16 new). The acceptance run: a mocked check whose search finds only an unlisted blog gives `unverifiable` with no sources, one queue entry, and the stored data contains neither the claim text, nor the query string of the page address, nor any key. Also: one count per check, nothing happens when off, exactly one open-web search per check, hostile titles, 404 without `ADMIN_TOKEN` on every admin path, 401 for a missing, wrong or malformed token, 429 for guessing, a short token refuses to start, assessment needs the reviewer's key and runs once per period, accept yields a draft that the real parser takes, invalid drafts are refused with 422, a domain that is not the host or its parent is refused, reject is remembered, block drafts, no domain, text or key in the logs.
- **Web:** 33 tests; a render test feeds the admin entry hostile site text (script, `onerror`, `javascript:` links) and parses the output.
- **Browser (Playwright, 8 tests now):** a check with a claim no listed source covers shows no verdict and no cited source; the admin page rejects a wrong token; the right one lists the domain; Assess shows the quotes; Accept gives a draft containing `domain: news.example`; axe finds no violations on that page.
- **Real services (dev probes):** `evals/src/probe-discovery.ts` (one real Tavily search without a domain filter: accepted) and `probe-assess.ts` (real model and real sites, below). Cost: one search credit and about $0.01.

## Live check

- **Discovery on a real search** ("Mindestlohn Deutschland 2026 Höhe"): 8 unlisted domains, mostly SEO and payroll sites (taxmaro.com, finanz.de, personio.de), plus dgb.de. That is why a check keeps only the first 5, and why the human review matters: most of what comes back is not worth listing.
- **Assessment on three real domains**, after tightening the prompt and the tier rule:
  - destatis.de: tier 1, primary. Correct, with real quotes from its imprint (publisher, editorial contact, corrections form).
  - taxmaro.com: tier 3, a company, not neutral. Reasonable.
  - dgb.de: **tier 1, "primary"**, although the model's own summary calls it an interest group. This is wrong for our policy (a trade union confederation is an advocacy organisation). I added a prompt rule against it and a code rule that a tier needs quotes about two points; the model still got there, because it found a real imprint quote and a real menu quote. The code cannot tell that an advocacy organisation is not a primary source.
  - So the proposal is useful for the clear cases and unreliable for the interesting ones. It is labelled "a hint for you, not an approval", the evidence quotes are shown so a reviewer can check them, and nothing is applied automatically. I would not trust the proposed tier without reading the quotes.

## Limits

- **Public instances:** anyone's checks fill the queue. Every field is treated as hostile, the queue is capped, and counts are per check, but a determined spammer can still push a domain up by running many real checks. A per-IP cap on insertions is not built; the check rate limit applies.
- **The assessment is a model's opinion** about a site, resting on a few pages. Sites that block automated requests give "unclear". It does not check the sources' accuracy.
- **Discovery costs a search credit** per check whose claim found no listed source; it is off by default and only runs when `SUGGEST_SOURCES` is set.
- **Admin token over HTTP is readable:** use HTTPS (already required for keys). On Workers, `ADMIN_TOKEN` can be replaced with Cloudflare Access (M6b).
- **The admin page was not tested with a screen reader**, only with axe.
- **Accepted drafts are not tracked after the pull request:** if nobody merges the entry, the domain stays "accepted" in the queue and is not suggested again.

## Next

M6 (container deploy), which also needs your Impressum and privacy-policy details. Nothing is pushed: there is no remote yet.
