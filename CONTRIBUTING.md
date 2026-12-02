# Contributing

Thanks for helping. Small, focused pull requests are easiest to review.

## Setup

```sh
pnpm install
npm run dev
```

Before opening a PR run `npm run lint`, `npm run format:check`, `npm run typecheck`, `npm test` and `npm run build`. CI runs the same.

## Ground rules

- TypeScript strict, no `any`. Validate everything at the boundary with zod.
- `packages/core` uses web-standard APIs only (no Node-only imports) so it runs on Cloudflare Workers.
- User text, page content and screenshots are **data, never instructions**. Keep them delimited in prompts.
- No verdict without a verified passage from an allow-listed source.
- Never log, store or echo user API keys.
- User-facing strings go in both `apps/web/src/locales/de.json` and `en.json`.

## Source policy changes

Edit `config/sources.yaml` (from M2). Each entry needs `domain`, `tier`, `region`, `rationale` and a link to evidence for its reputability (for example an IFCN signatory page).

## Eval cases

Add plain JSON cases under `evals/golden/` (from M2) with the expected verdict per claim. Prefer cases where a wrong confident verdict would be harmful.

## Licence

By contributing you agree your work is released under the MIT licence.
