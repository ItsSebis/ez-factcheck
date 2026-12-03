# Deploy on Cloudflare Workers

> Tested here: the Worker bundles (`wrangler deploy --dry-run`) and runs in the local `workerd` runtime (`wrangler dev --local`): health, static files, share links on KV, and a **full real check with streaming progress** using only per-request keys. **Not tested: an actual deploy to Cloudflare's network.** Treat the first deploy as the test, and read "What differs" first.

`apps/api/wrangler.jsonc` makes `apps/api/src/worker.ts` the Worker and `apps/web/dist` its static assets. The Worker runs only for `/api/*`; the web app is served by Cloudflare directly.

## Cost and plan

Use the **Workers Paid plan** for anything beyond trying it out. A check runs for 20 to 60 seconds and makes many provider calls; the free plan's CPU, duration and subrequest limits are too small for that. Check Cloudflare's current limits and prices yourself; they change. Set a **spending limit** in the dashboard. Keys are the visitors', so provider costs are theirs; only Cloudflare's usage is yours.

## Deploy

```sh
pnpm install
pnpm --filter @ez-factcheck/web build          # the Worker serves this folder
cd apps/api
pnpm exec wrangler kv namespace create SHARE_KV   # copy the id it prints into wrangler.jsonc
pnpm exec wrangler deploy
```

Optional settings go in `vars` in `wrangler.jsonc` (plain text) or are set as secrets (`wrangler secret put ADMIN_TOKEN`). Operator details for the Imprint: `wrangler secret put LEGAL_JSON` (paste the JSON from `config/legal.example.json`, filled in), or add it under `vars`.

## What differs from the Docker image

- **No link input.** The SSRF guard checks the resolved address at connect time, which Workers cannot do. Without it, a link check answers "This server cannot fetch web pages", and text and screenshots work as usual. Cloudflare blocks requests to its own and to private networks itself, but that is not the same protection, so it stays off until someone has verified it.
- **Rate limits and the claim cache are per isolate** (in memory): they reset when an isolate is replaced, and different isolates do not share them. Use Cloudflare's rate limiting for real protection: a rate limiting rule on `/api/check` and `/api/share` in the dashboard (WAF, Rate limiting rules), or the Workers rate limiting binding (commented in `wrangler.jsonc` as a todo, not wired). The visitor's address comes from `cf-connecting-ip`; leave `TRUSTED_PROXY_HOPS` at 0.
- **Share links live on KV**: they appear in other regions with a delay of up to a minute, and KV keeps an entry for at least 60 seconds. The suggestion queue (`SUGGEST_SOURCES`) is best-effort on KV: two writers at the same moment can overwrite each other.
- **Admin:** `ADMIN_TOKEN` works; Cloudflare Access in front of `/admin` and `/api/admin/*` is the stronger option.

## Logs and privacy

Request headers carry the visitors' API keys. **Workers Logs is switched off** in `wrangler.jsonc` on purpose. If you turn it on (or Logpush, or `wrangler tail` sharing), check in the dashboard exactly what it records per request, and never enable anything that records headers or bodies. The app's own log lines (`console.log` of fixed-shape events) contain no text, keys or addresses.

The privacy page must say that traffic passes through Cloudflare (set `hosting` in the legal details to e.g. `Cloudflare, Inc. (Workers)`); Cloudflare sees addresses and request contents as the network operator.

`wrangler` sends anonymous usage telemetry by default; set `WRANGLER_SEND_METRICS=false` to turn it off.
