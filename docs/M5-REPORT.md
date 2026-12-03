# M5 report: polish and share (2026-12-03)

Acceptance (PLAN.md): Lighthouse accessibility at least 95, one Playwright end-to-end test.

**Status: met.** Lighthouse accessibility is 100 on all five pages audited. The Playwright suite has 7 tests, all passing, and it runs in CI.

## What was built

- **Store interface** (`packages/core/src/store.ts`): `put(key, value, ttl)`, `get`, `delete`. A memory store (expiry, size cap) in core; a SQLite store on Node's built-in `node:sqlite` (`apps/api/src/sqlite-store.ts`, no native dependency). Workers get KV or D1 behind the same interface in M6b.
- **Share links** (`apps/api/src/share-route.ts`, `packages/core/src/share.ts`): `POST /api/share`, `GET` and `DELETE /api/share/:id`. The creator gets an expiry date and a delete token, shown once. The link is `#/r/<id>` (a hash route, so a static host needs no rewrite rules). The privacy note comes before the button and says plainly that the text you checked is stored.
- **Exports:** copy as Markdown (in the result's language, markup from the input escaped, links http(s) only), JSON download, a 1200x630 PNG card (summary, three grades, up to four claims), and a print view (navigation and forms hidden, link targets written out, collapsed sections opened).
- **Pages:** About, how it works and limits (DE/EN) with the verdict meanings, the limits and the privacy facts; a "how this works and what it cannot do" link inside every result; a short landing section on the start page and the no-key screen.
- **Shared view:** a banner with the dates, "automated check, not a verdict from a person", and a plain message for expired or deleted links.
- **Wording fix found on the way:** the German summary said "1 prüfbare Aussagen"; singular and plural are now right in both languages (tested).

## Proof

- **Unit and API tests:** core 431, API 71 (12 new for share links: create/read/delete, wrong or missing delete token, lifetime cap, off switch, malformed ids, oversized body, `javascript:` source link refused, expiry, rate limit, no content or id in logs, SQLite across a restart and the row cap), web 31 (8 new: Markdown escaping, `javascript:` never emitted, parentheses in URLs, wrapping for the card). `pnpm abuse` 20 of 20.
- **Playwright, 7 tests, real Chromium** (`pnpm --filter @ez-factcheck/web e2e`, against the real app with a scripted fake provider and search, nothing leaves the machine):
  1. No key, then settings, then a check, copy Markdown (clipboard read back), JSON download parsed, PNG download checked by its signature, share link created, **opened in a separate browser context with no keys or cookies**, print emulation checked (navigation hidden, link target printed, PDF produced), link deleted, the visitor then sees "This link does not work".
  2. A screenshot is picked, a non-image is refused before anything is sent, the image is uploaded and checked.
  3. The About page and the German/English switch.
  4. Four runs of an axe-core scan (WCAG 2 A/AA, 2.1 A/AA and best practice) over every page and the result, shared and samples views: light and dark, 1280 and 360 px wide. Zero violations.
- **Lighthouse accessibility: 100** on the start page, settings, about, samples and a shared result (light, desktop; Chromium from Playwright, Lighthouse run from outside the repo).

## What the browser found (the first time the UI was driven in a real one)

- **Dark mode was unreadable.** The components had `dark:` variants but the page never got a dark background, so light grey text sat on white. Fixed with `color-scheme` and a themed body, and every remaining `text-neutral-500` got a dark variant. Lighthouse did not catch this (it audits light mode only); axe in dark mode did.
- **A `<form>` carried `role="tabpanel"`**, which is not allowed. The panel is now a `div` around the form.
- **Print:** an empty bordered box stayed behind and the "Why?" and opinion sections stayed closed. Fixed with CSS plus `beforeprint`/`afterprint` handlers (tested).
- The UI switches to the language of the checked text, and the samples page switches to the sample's language. That is intended, but it makes tests language-sensitive; the e2e tests account for it.

## Limits

- **Lighthouse and axe cannot judge everything.** No manual pass with a screen reader, no keyboard-only walk-through by a person, no real phone, no Firefox or Safari. Only the Lighthouse accessibility category was run, not performance.
- **Paste (Ctrl+V) and drag-and-drop of a screenshot, and the downscale of a large image, are still not exercised in a browser.** The file picker path is. This closes only part of the M3 item.
- **The delete token lives in the page.** Close or reload the tab and it is gone; the link then lives until it expires. A "my links" list would need local storage; not built.
- **Share links default to memory** and vanish on restart unless `SHARE_DB_PATH` is set. A reverse proxy's access log will contain share ids (see `docs/hardening.md`).
- **A shared result contains the checked text.** That is stated before sharing, but the text of a private message would be stored on the server for up to 30 days if someone shares it.
- **Print was checked** through emulation, a screenshot and a PDF being produced, not on paper or in other browsers' print preview. `::details-content` is Chromium only; other browsers rely on the print events.
- **No Impressum or privacy page yet** (M6: needs your details). The About page has the privacy facts, not the legal text.
- The landing page is a section on the start page, not a separate marketing page.

## Next

M5b (source suggestions and admin review) per PLAN.md, or M6 (container deploy). M5b needs the `Store` interface, which now exists; it also needs the allow-list filter in M2 to return dropped hits, which it does not yet.
