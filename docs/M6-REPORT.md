# M6 report: deploy, container first (2026-12-03)

Acceptance (PLAN.md): `docker run` from the published image works on a clean machine with only env vars for optional settings; the ZimaOS import works; hosted mode stays off by default.

**Status: partly met.** Everything that does not need the operator's legal details is built and tested, with three gaps: nothing is published to GHCR yet (no remote), the multi-arch build has never run (no `buildx` here), and the ZimaOS import was not tried on ZimaOS. The Imprint and privacy page works but has placeholders until the operator's details are provided.

## What was built

- **One image** (`Dockerfile`, multi-stage on `node:24-alpine`): builds the web app, bundles the server into a single file with esbuild, and the final stage holds only that file, the static files and `config/sources.yaml`. Non-root user, `HEALTHCHECK` on `/api/health`, 250 MB. The API process serves the web app too (`apps/api/src/static.ts`: all files read into memory at start, so a request can only reach files from the build folder; SPA fallback; hashed assets cached for a year; a strict Content-Security-Policy on the HTML).
- **Settings by environment only:** `WEB_DIST_DIR`, `SOURCES_FILE` (mount your own source list), `SHARE_DB_PATH` and `SUGGEST_DB_PATH` (SQLite under `/data`, the one writable volume), `LEGAL_FILE` / `LEGAL_JSON`, `HOST`, plus everything from M4 and M5.
- **`docker-compose.yml`:** read-only root filesystem, `cap_drop: ALL`, `no-new-privileges`, a volume for `/data`, `HOSTED_MODE=false`, image name from `EZFC_IMAGE` or the GHCR default.
- **`deploy/zimaos-compose.yml`:** the same container with the `x-casaos` block (title, tagline, description in English and German, port, data folder, architectures, environment hints).
- **CI:** `.github/workflows/release.yml` builds `linux/amd64` and `linux/arm64` with QEMU and buildx and pushes to GHCR on tags `v*.*.*` (`:x.y.z`, `:x.y`, `:latest`). `ci.yml` got an `image` job that builds the image, starts it with no configuration, and checks health, the page and `hostedMode:false`, and a Playwright step.
- **Cloudflare Workers** (`apps/api/wrangler.jsonc`, `src/worker.ts`, `src/kv-store.ts`): the same app on Workers with the source list bundled as text, share links on KV behind the same `Store` interface, the visitor's address from `cf-connecting-ip`, the web app as static assets (Worker only for `/api/*`), static security headers in `apps/web/public/_headers` (a test keeps them equal to the Node server's), Workers Logs off.
- **Imprint and privacy page** (`#/legal`, footer link on every page): operator details come from `LEGAL_JSON` / `LEGAL_FILE` and are served at `/api/legal`; without them the page shows marked placeholders and a warning. The example file with `REPLACE` values is refused at start. German text is the binding one, English a courtesy translation. The privacy text describes what this software does; it is a template, not legal advice.
- **Docs:** `docs/deploy-proxmox.md` (Docker, VM vs LXC, Caddy, Nginx Proxy Manager, Cloudflare Tunnel, `TRUSTED_PROXY_HOPS`, keeping keys out of proxy logs), `docs/deploy-zimaboard.md`, `docs/deploy-cloudflare.md`.

## Proof

- **The image on a clean start** (local Docker 29, x86-64): `docker run` with no configuration answers health and the page, `hostedMode:false`, runs as uid 1000, `/data` writable and `/app` not, `HEALTHCHECK` reports healthy. With a read-only filesystem and all capabilities dropped it still runs. An unedited `legal.example.json` makes the container refuse to start; a filled-in one is served.
- **Compose:** `docker compose config` is valid; share links survive `restart` and `down` + `up` (the volume), and are gone after `down -v`.
- **Static server:** the built bundle and the image serve the files, the SPA fallback and a JSON 404 for `/api`; a test tries path traversal and the `_headers` file.
- **Browser:** all 10 Playwright tests pass against the server with the CSP on, and the main flow fails on any CSP violation in the console. New: the legal page with and without operator details (a mail link only for a plain address), and an axe scan of it.
- **Workers, locally (`wrangler dev --local`, workerd):** health, config, static files and SPA fallback, a JSON 404 for unknown API paths, a share link created and read back through KV, and **a full real check** (OpenRouter and Tavily, keys only in request headers): events streamed live (0 s, 21.6 s, 29.9 s), the claim came out `true` from statistik.arbeitsagentur.de, $0.003. The Worker log contained neither key.
- **Tests:** API 98 (new: static files, legal details), web 35, core 459; `pnpm abuse` 20 of 20 on the Node server.

## Limits

- **Not published, not multi-arch:** no remote exists, so no workflow has run; the arm64 image has never been built. `release.yml` is written, not exercised. The first tag push is the real test.
- **ZimaOS import not tried.** The compose file is valid and the image runs, but I have no ZimaBoard or ZimaOS here, and the menu names in the guide come from documentation.
- **Workers was not deployed.** Local `workerd` is close but not Cloudflare's network. Known differences are in `docs/deploy-cloudflare.md`: no link input (the connect-time address check cannot be done there), per-isolate rate limits and cache (use Cloudflare's rate limiting), KV delays, a best-effort suggestion queue. The Workers rate-limit binding is a todo.
- **Rate limits behind a proxy need `TRUSTED_PROXY_HOPS`**, and a wrong value either merges all visitors or lets them dodge the limit. Documented, tested at the code level (M4), not checked against a real Caddy or tunnel.
- **The privacy text is a template.** It needs a check against the operator's real setup, and the Imprint fields are the operator's to supply.
- **250 MB image:** mostly Node itself; not optimised further.

## Next

The legal details (see the list in the chat), then tag a first version to run the release workflow once a remote exists. After that: M7 (browser extension).
