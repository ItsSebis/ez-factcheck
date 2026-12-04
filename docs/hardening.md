# Hardening (M4)

What the server does to stay up and keep your data out of its own logs. All limits are environment variables with safe defaults; see `.env.example`.

## Abuse controls

| Control                                                       | Default                                                                                                                             | Where                                        |
| ------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------- |
| Rate limit per client (token bucket) for `/api/check`         | 10 per minute, burst 5                                                                                                              | `rate-limit.ts`, `context.ts`                |
| Rate limit for `/api/test-key`                                | twice the check allowance                                                                                                           | same                                         |
| Hosted mode (`HOSTED_MODE=true`)                              | half the allowance                                                                                                                  | `context.ts`                                 |
| Checks running at once, per client / in total                 | 2 / 10                                                                                                                              | `ConcurrencyLimiter`                         |
| Overall deadline for one check                                | 300 s, then an error event and the slot is freed                                                                                    | `check-route.ts`                             |
| Text length, claims per run, tokens per run, searches per run | 8,000 chars, 15, 250,000, 25                                                                                                        | `env.ts`, core budget                        |
| Request body                                                  | about 5.4 MB (a 4 MB image as base64); text over twice the limit is refused before parsing                                          | `check-route.ts`                             |
| Image                                                         | type judged by its bytes, 4 MB                                                                                                      | core `ingest/image.ts`                       |
| URL                                                           | 2,048 characters, SSRF rules (M3)                                                                                                   | core `ingest/ssrf.ts`                        |
| SearXNG address (supplied by the visitor)                     | public https only, connect-time address check, a few ports; private networks only with `SEARXNG_ALLOW_PRIVATE=true`; off on Workers | `providers/searxng.ts`, `safe-fetch-node.ts` |
| Slow clients                                                  | headers within 15 s, request within 60 s, idle connections closed after 5 s                                                         | `server-limits.ts`                           |
| Open connections, header count, header size                   | 1,000, 50, 16 KB                                                                                                                    | `server-limits.ts`                           |

Refused requests get `429` with `Retry-After` (`too_many_requests`), or `503` (`busy`) when the whole server is at its cap. Invalid requests still use up rate-limit tokens, so probing with bad input is not free.

**Client identity.** The limit key is the socket address. `X-Forwarded-For` is ignored unless `TRUSTED_PROXY_HOPS` says how many reverse proxies you run; then the entry that many positions from the right is used. A client cannot choose its own key by adding entries on the left. If you run behind Caddy, a tunnel or a load balancer and leave this at 0, every visitor shares one address and one limit. IPv6 clients are grouped by /64.

**What the limiter does not cover.** The state is in memory (one process; it resets on restart). On Cloudflare Workers use Cloudflare's rate limiting instead (M6b). The limits protect your server and your wallet in hosted mode; with user keys, a flood costs the flooder.

## Transient provider errors

`retryingLLM` and `retryingSearch` (core, `providers/retry.ts`) retry rate limits, server errors and network errors up to 2 times with exponential backoff and full jitter, following `Retry-After` (a wait over 15 s is not worth waiting for: the error is passed on). A timeout is retried once. A bad key, no credit, a bad request or unreadable model output is never retried. Retries stop when the client disconnects or the deadline hits.

## Claim cache

A `true` or `false` verdict and its public sources are kept for `CLAIM_CACHE_TTL_HOURS` (6) and reused for the same claim. The key is a SHA-256 hash of the normalised claim plus language, period, source-list version and model ids. The value holds the verdict, confidence, templated explanation and public sources: never the claim text or any text of the user. `misleading` (it carries a free-text note about the claim) and `unverifiable` (often a retrieval miss) are not cached. A check without a search key never reads the cache. In memory only.

## Share links

`POST /api/share` stores the result JSON (which includes the text that was checked), its expiry and the SHA-256 of a delete token. No keys, no request headers, no client address. The id is 128 random bits and is never listed, so the link is the access control; `GET` answers with `X-Robots-Tag: noindex`. A result must pass the same schema as a fresh one (so `javascript:` links are refused), is limited to 256 KB, and is validated again when read. Lifetime is capped by `SHARE_MAX_TTL_DAYS` (30; 0 turns links off). Creation is rate-limited like checks. The log records only that a link was created or deleted. Note that a reverse proxy's access log will contain share ids from `GET /api/share/<id>`: treat that log like the links themselves. Memory by default; `SHARE_DB_PATH` keeps links in a SQLite file.

## Source suggestions and the admin area

Off unless `SUGGEST_SOURCES=true`. A check whose claims found no allow-listed page does one extra open-web search with the user's own search key. Unlisted hits are reduced to domain, page address (query string and fragment removed) and title, at most 5 per check, and counted once per check. The hits never reach the evidence path (the function that returns them has no snippet or content field), so a suggested domain can never be cited. The queue is capped (`SUGGEST_MAX_ENTRIES`; when full, the weakest pending entry goes first, decisions stay), and a rejected, blocked or accepted domain is not suggested again. It stores no claim text, input text, key or client address; the tests check this.

On a public instance anyone's checks fill the queue, so every field is treated as hostile: hosts must match a strict pattern, URLs must be http(s) without credentials, titles lose control characters and are capped, and the admin page renders everything as text (a render test parses the output) with http(s)-only links. A site that wants to be listed can raise its hit count only by showing up in real checks; there is no way to submit a domain.

`/api/admin/*` does not exist (404, like any unknown route) unless `ADMIN_TOKEN` is set (at least 16 characters). With it, a missing or wrong bearer token is 401, compared in constant time on SHA-256 hashes, and every attempt counts against a rate limit, so guessing is slow. Set the token only over HTTPS. Assessing a domain fetches a few of its pages through the SSRF-safe connector and uses the reviewer's own key (sent as in a check); the model's quotes are verified word for word against the fetched pages, unverified quotes are dropped, and a tier proposal without a verified quote becomes "unclear". The assessment is a hint, never an approval. Accept and Block only return a draft entry, validated with the real schema and parsed again together with the current `sources.yaml`; nothing writes the file. `evidence` links in `sources.yaml` are now http(s) only.

## Logging

Log events (`request-log.ts`) have a fixed shape: route pattern, status, duration, input type, outcome, error kind, counts of claims, searches and tokens, cost. The type has no field for text, URLs, keys, headers or addresses, and the tests check real log output against secrets. Unhandled errors log the error class only and answer with a fixed message. Configure your reverse proxy so its access log does not record request headers (they carry keys) or bodies.

## Prompt injection

Text, page content, screenshot text and search snippets are data. They reach the model only inside one `<untrusted_input>` block per call, with our own structure tags in the text defanged, and every system prompt says to treat that block as data. Beyond the prompts, code decides: a true or false verdict needs a quote that is verbatim in a page from the allow-list, related to the claim and (for claims about the present) not stale; the judge pass can only downgrade; the search is restricted to listed domains whatever the model asks for, with queries capped at 300 characters; the explanation is a template. `injection.test.ts` runs 12 payload kinds through every step and checks the containment and the gates, including an "obedient model" that tries to produce a verdict from injected text. Results are rendered as text by React, source links are http(s) only, and the render tests parse the output for live markup.

## The abuse test

`pnpm abuse` starts the real app on a real socket with fake providers and attacks it: malformed, deeply nested and oversized bodies, long URLs and headers, too many headers, control characters, odd methods and paths, header injection, 16 internal or odd URLs through the API (none may touch the network), parallel-check and connection floods, slowloris and stalled-body clients, a client that disconnects mid-check, rate-limit bursts with rotating `X-Forwarded-For`, and a check that no key or input appears in logs or error responses. It runs in CI.
