# EZ-Factcheck

Paste a text and get back, in about a minute:

1. a list of **factual claims**, each marked `true` / `false` / `misleading` / `unverifiable` / `vague guess`, with reputable sources,
2. a list of **opinions**, with hints on how to weigh and criticise them,
3. **three grades** for the whole text: factfulness, neutrality, opinion share.

It shows its work and admits uncertainty. It is **not a truth oracle**.

Open source (MIT), **bring your own key**: you use your own LLM API key and search API key (Tavily, or Brave Search or your own SearXNG as alternatives; a developer API key billed per token, **not** a chat subscription login). Keys stay in your browser, are never logged and never stored by the server. No accounts, no tracking, inputs are not stored. To use your keys on a second device, use a password manager or the encrypted settings code in Settings; use a capped, dedicated key ([docs/api-keys.md](docs/api-keys.md)).

> Status: early development (milestone M0, project setup). See [PLAN.md](PLAN.md) for the roadmap.

## Quick start

Requirements: Node 22+ and [pnpm](https://pnpm.io).

```sh
pnpm install
npm run dev     # API on :8788, web on :5173
npm test
npm run build
pnpm abuse       # attack the real server with fake providers
# browser tests (Playwright, fake providers; first time: pnpm --filter @ez-factcheck/web exec playwright install chromium)
pnpm --filter @ez-factcheck/web e2e
```

## Layout

| Path            | What                                                                          |
| --------------- | ----------------------------------------------------------------------------- |
| `packages/core` | Pipeline, schema, decision table, provider interfaces. Web-standard APIs only |
| `apps/api`      | Hono API. Runs on Cloudflare Workers and on Node                              |
| `apps/web`      | Vite + React + Tailwind single-page app (German + English)                    |
| `config/`       | Source policy (`sources.yaml`, added in M2)                                   |

## Environment variables

All optional, see [.env.example](.env.example). Share links (`SHARE_*`) are on by default for 7 days, up to 30; set `SHARE_MAX_TTL_DAYS=0` to turn them off. Hosted mode (operator keys) is **off** by default.

## Browser extension

A Chrome extension (side panel, right-click "EZ-Check this", check a page, check a screenshot of the tab) that talks to your own server: [apps/extension/README.md](apps/extension/README.md). Store listing and privacy text drafted in [docs/extension-privacy.md](docs/extension-privacy.md).

## Deployment targets

One codebase, two targets. Visitors bring their own API keys, so a public instance costs you only the server.

```sh
docker compose up -d --build     # then open http://localhost:8788
```

- **Docker** (home server, Proxmox, ZimaBoard): [docs/deploy-proxmox.md](docs/deploy-proxmox.md), [docs/deploy-zimaboard.md](docs/deploy-zimaboard.md). Images for amd64 and arm64 are published to GHCR when a `v*.*.*` tag is pushed. HTTPS is required for a public instance because keys travel in request headers.
- **Cloudflare Workers**: [docs/deploy-cloudflare.md](docs/deploy-cloudflare.md) (runs locally in `workerd`; not yet tested on a real deploy; no link input there). A GitHub Actions workflow deploys it on release tags once the Cloudflare secrets exist..
- A public site in Germany needs an Impressum and privacy policy: see `config/legal.example.json` and section 6 of the Docker guide.

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md). Source policy entries and eval cases are designed for community pull requests.

## License

[MIT](LICENSE)
