# M2b report: BYOK (2026-12-03)

Acceptance (PLAN.md): a check works with only a user-supplied key and the server has no provider key configured; a test proves keys never appear in logs, responses or stored data.

**Status: met.**

## What was built

- **API** (`apps/api`):
  - `byok.ts`: one place that reads credentials from headers (`X-LLM-Provider`, `X-LLM-Key`, `X-Search-Key`, `X-LLM-Model-Extract|Verify|Judge`). Model ids are validated against a strict pattern.
  - `POST /api/test-key`: one tiny request per distinct model and one search if a search key is given. Returns per-model results and capability warnings (`no_search_key`, `no_vision`).
  - `/api/check` now uses the same credential code and accepts model overrides.
- **Web** (`apps/web`):
  - Settings page: provider, keys, models per role (placeholders show the defaults), "Test key", "Remove keys from this device".
  - Check page: text box, live progress from the SSE stream, cancel, the existing result view, cost line (tokens, searches, USD if the provider reports it), provider-warning count.
  - "Add your key" empty state when no key is set. Warning banner when no search key is set.
  - Samples moved to their own tab.
  - DE/EN copy for everything new.

## Key storage decision

Keys live in `sessionStorage` (this tab only) by default. A checkbox "Remember my keys on this device" moves them to `localStorage`. Provider and models are preferences and always sit in `localStorage`. Switching the checkbox off removes the keys from `localStorage`. Reason: a shared or borrowed computer should not keep a key by accident.

## Proof that keys do not leak

`apps/api/src/byok.test.ts` (17 tests):

- Five hostile provider behaviours (error body echoes keys, plain-text echo of the Bearer header, network error text with keys, 200 body with keys in content, 429 text with a key), on both `/api/check` and `/api/test-key`: no key in the response, none in anything written to `console.*`, `process.stdout` or `process.stderr`.
- Validation errors do not echo header values.
- Outbound requests: keys only in the auth header, never in URL or body; only the three provider hosts are contacted.
- The server remembers nothing between requests (a later request without credentials fails).
- Web: tests that keys go to exactly one store, `clearKeys` removes both, and keys are only ever sent as headers.

## Live check (real HTTP through the Vite proxy)

- API started with an empty environment (no provider keys at all).
- `/api/test-key` with a Gemini key and a Tavily key: both ok. With a bad OpenRouter key: `invalid_key` for each model, no key in the answer.
- `/api/check` with the 2023 unemployment claim: all event types streamed, verdict `true`, 5,724 + 615 tokens, 1 search.
- The key values appear in neither the stream, the API log nor the Vite log.

## Not done / limits

- The UI itself was not driven in a browser (no browser in this environment). Parts that can be tested without one are covered by unit tests; the page needs a manual look.
- Keys in browser storage are readable by any script on the page. The CSP and "no third-party scripts" rule belong to M4/M6.
- The settings page does not yet show per-provider pricing hints.
- `no_vision` warning is wired but all current presets support vision; it matters for M3.

## Next

M3 (URL and screenshot input) per PLAN.md, after your go.
