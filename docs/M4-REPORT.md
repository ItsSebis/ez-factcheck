# M4 report: hardening (2026-12-03)

Acceptance (PLAN.md): the abuse test script passes.

**Status: met.** `pnpm abuse` passes 20 of 20 against the real app on a real socket, and it runs in CI. Details of each control are in `docs/hardening.md`.

## What was built

- **Rate limiting:** a per-client token bucket on `/api/check` (10 per minute, burst 5) and `/api/test-key` (twice that), half as much in hosted mode, `429` with `Retry-After`. Memory-bounded. The client is the socket address; `X-Forwarded-For` counts only for the number of reverse proxies in `TRUSTED_PROXY_HOPS`, and a client cannot choose its key by adding entries. IPv6 is grouped by /64.
- **Input and run caps:** parallel checks per client (2) and in total (10), an overall 300 s deadline per check that stops a stuck provider and frees the slot, a body size cap, a 2,048-character URL cap, a 300-character search query cap.
- **Slow-client and flood limits on the Node server:** header, request and idle timeouts, header size and count, and a connection cap.
- **Retry with backoff** (`providers/retry.ts`): rate limits, server and network errors retried up to 2 times with jittered exponential backoff, following `Retry-After`; a timeout once; a bad key, no credit or unreadable output never. Stops when the client leaves.
- **Claim cache** (`cache.ts`): `true` and `false` verdicts and their public sources, keyed by a hash of the normalised claim plus language, period, source-list version and models; no claim or user text is stored; `misleading` and `unverifiable` are not cached; a check without a search key never reads it.
- **Logging without inputs:** log events have a fixed type with no field for text, URLs, keys, headers or addresses. Crashes log the error class only and answer with a fixed message. Security headers and JSON 404 on every API response.
- **Prompt-injection tests:** 12 payload kinds (including forged closing tags, JSON verdict smuggling, role-play, prompt-leak requests, HTML, `site:` operators) run through every pipeline step as text, search snippet, screenshot transcript and page text.
- **Output safety on the web side:** source links are http(s) only (schema and rendering), and render tests parse React's output for live markup.
- **Error states:** `too_many_requests`, `busy`, the deadline `timeout` and the internal error have DE/EN messages in the web app.

## Proof

- **Abuse script, 20 checks:** malformed, empty, deeply nested (200,000 levels) and oversized bodies; long URL; control characters, NUL, lone surrogates, RTL tricks; odd methods and paths (never 5xx); header injection with CRLF; a 20 KB header and 120 headers; 16 internal or odd URLs through the API with no outbound request; 6 parallel checks (2 run, 4 refused with `Retry-After`); a 150-connection flood (over 40 dropped, server recovers); slowloris and a stalled body (both cut off); a client that disconnects mid-check (slot freed); a burst of 15 against the rate limit; rotating `X-Forwarded-For` (no effect); no key or input in any log line or error body.
- **Tests:** core 423, API 59 (rate limiter, concurrency, client identity, deadline, logging, headers), web 23 (including XSS render tests), evals 16.
- **The injection tests can fail:** with the tag escaping switched off, 9 of the 32 injection tests fail; with it restored, all pass. The render checker has its own test showing it catches a live `<img onerror>` and a `javascript:` link.
- **Live:** the real server with only user keys sent per request. The same two claims twice: first run 29 s, 2 searches, $0.0031; second run 16 s, 0 searches, $0.0009, same verdicts (`true`, `true`). The log lines show claims, searches, tokens and cost, and no text or key.

## Found by this milestone

1. **Slowloris was not cut off.** The abuse script showed that trickled headers and a stalled body kept their connection. Cause: Node enforces header and request timeouts on a sweep that runs every 30 s by default, and the interval can only be set when the server is created. Fixed: the limits are passed as server options at creation (`serverOptions` in `server-limits.ts`) with a sweep of 250 ms to 5 s. Before the fix 2 of the 20 checks failed; after it, none.
2. **Source links were not checked.** The schema accepted any URL, including `javascript:`. Not reachable today (a policy match needs a real host name) but share links in M5 will load stored results. Fixed in the schema and the renderer.
3. **Search queries were unbounded** when written by the model. Capped at 300 characters.

## Limits

- **The rate limiter and the cache live in one process's memory.** They reset on restart and are not shared between instances. Workers need Cloudflare's rate limiting (M6b).
- **`TRUSTED_PROXY_HOPS` must be set behind a proxy.** At 0, everyone behind Caddy or a tunnel shares one address and one limit. The default is the safe choice for a server on the open internet, and it is documented in `.env.example` and `docs/hardening.md`.
- **A stopped check does not cancel the provider call in flight.** The deadline and a client disconnect stop the run and free the slot, but a model call already sent runs to its own timeout (up to 180 s). The cost is bounded by the token budget.
- **A cache hit still runs segmentation, opinions and neutrality.** Only the per-claim search, evidence and judge steps are saved (about 70% of the cost in the live example). A cache for the whole text is not built; the claim-level cache is the one PLAN.md describes.
- **No Turnstile or CAPTCHA.** PLAN.md says to add it only if abuse appears.
- **The abuse script uses fake providers.** It proves the server's behaviour, not the providers'. It also cannot show behaviour behind a real reverse proxy.
- **The web UI was not driven in a browser** (none here), so the 429 and busy messages are covered by translation key tests and the API tests, not by a screenshot.
- **The prompt-injection tests prove containment and the code gates**, not that a real model ignores an instruction inside the data. That is what the two golden injection cases and the system prompts are for; more live injection cases in the golden set would be a cheap next step.

## Next

M5 (polish and share): share links with expiry, exports, print view, the About page and an accessibility audit. It will need the `Store` interface (results only, no inputs), which does not exist yet. I'll wait for your go.
