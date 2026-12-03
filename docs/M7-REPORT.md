# M7 report: browser extension (2026-12-03)

Acceptance (PLAN.md): install unpacked in Chrome, check a selected tweet and a full article page, the key persists, store-listing privacy text drafted. Firefox is a stretch goal.

**Status: met in automation, with three things only a person can check** (below): the real toolbar click and side panel, the right-click menu, and a real tweet. The extension runs in a real Chromium, checks a full article page and selected text, keeps the key across a restart, and holds no host permission at install. The store text is drafted, nothing is submitted.

## What was built

- **`packages/ui`** (the refactor PLAN.md called for): the result view, source card, settings form, API client (with a configurable server address), progress reducer, image preparation, export helpers and the shared translations moved out of `apps/web`. The web app and the extension both use it. Behaviour of the website did not change: all 10 browser tests, 98 API tests and the rest still pass.
- **`apps/extension`** (Manifest V3, Chrome 116+):
  - **Side panel** with the shared result view. Check and Settings views; German and English; follows the language of the checked text like the website.
  - **Right-click "EZ-Check this"** on selected text. The service worker opens the panel and hands the selection over through `chrome.storage.session`.
  - **Check selected text, Check this page, Check a screenshot of the tab** buttons. The page text comes from an injected extractor that uses Readability (like the server's link input) with a fallback to the biggest content block, ignoring navigation, ads, footers and hidden text, working on a copy; cut at a paragraph boundary at 8,000 characters, and the panel says so. Screenshots are scaled down with the website's code.
  - **Keys and settings** in `chrome.storage.local` only (never `sync`), no "this tab only" choice. Server address stored next to them.
  - **Permissions:** `activeTab`, `scripting`, `sidePanel`, `contextMenus`, `storage`. **No host permission.** The server you enter is requested as an _optional_ permission for exactly that host when you press "Save and allow"; `http://` is accepted only for a server on this computer; credentials and paths in the address are refused.
- **Docs:** `apps/extension/README.md` (install unpacked, how it works, what the browser test does not cover, a six-point manual check), `docs/extension-privacy.md` (single purpose, permission justifications, data-use disclosures, review notes: draft for you to check against the Web Store form).
- **CI:** the extension's unit and browser tests run in `ci.yml`.

## Proof

- **Unit tests (20):** the manifest permissions are pinned (no `host_permissions`, no content scripts, the exact optional list) and only the test build has host access; server address rules; the storage adapter and a round trip of save and load; job parsing; the background handlers with a stand-in chrome API (menu created, panel opened for the right tab, selection handed over, other menu items and empty selections ignored); page extraction on a realistic article (nav, ad, footer, script and hidden text left out, the page not modified, fallback for non-articles, paragraph-boundary cut, empty page). Core 459, ui 31, web 7, API 98, `pnpm abuse` 20 of 20.
- **Browser tests, real Chromium with the extension loaded (9, all passing):**
  - setup banner on first start; invalid server addresses refused with a message; settings saved; **close and reopen: server and keys are still there**; keys are in `storage.local`, `storage.sync` is empty, `storage.session` has no key;
  - **a full article page**: the panel extracts it, checks it, shows the title and address, and the original-text section contains the article but none of the navigation, ad or footer text;
  - a selection handed over like the right-click menu does, consumed afterwards;
  - selected text read through the button, and a clear message when nothing is selected;
  - a screenshot of the visible tab read and checked;
  - a page the extension may not read (`chrome://`) gives a clear message;
  - axe finds no violations in the panel (setup, settings, result; light and dark).
- **The production build, loaded in Chromium and asked what it holds:** `chrome.permissions.getAll()` returned `origins: []` and the five permissions; the manifest has no `host_permissions`.

## What the tests found

- **Keys were never saved.** The shared settings code writes the keys to one store and clears the other; my adapter gave it the same store twice, so it erased what it had just written. Found by the persistence browser test; now a separate throwaway store, plus a unit test of the round trip.
- **Shared translations were being mutated.** The web app merged its own keys into the object the ui package had imported; the ui package now hands i18next copies (a test checks that web keys do not shadow shared ones).
- **No `<main>` landmark in the panel** (axe, best practice). Fixed.
- **Capturing a tab needs `activeTab` or `<all_urls>`**, even with the page's origin allowed. In real use the toolbar click or the right-click menu grants `activeTab`; see the limits for what that means for tests.

## Limits

- **Not automated, check by hand once (README, section "Manual check"):** the real **toolbar click and side panel opening** (the panel runs as a normal tab in the browser test, and "the active tab" is then the most recent web page tab), the **right-click menu** (handler tested with a stand-in; the menu item itself was not clicked), and the **permission prompt** for the server (the test build has `<all_urls>` up front, because automation cannot click prompts or the toolbar icon; the released build has none of that). The `activeTab` grant that the released build relies on for **Check this page** and the screenshot is therefore only exercised by the permission listing and by reasoning, not by a run.
- **No real tweet was checked.** The "selected tweet" case is covered by the selection paths on a fixture page and by pasted text, not on x.com. Pages that build their text late (single-page apps) may need a moment; the page button reads the top frame only (the menu covers frames).
- **Not published.** Nothing is uploaded to the Chrome Web Store; the listing text is a draft, its fields change, and a privacy policy URL under your control is needed (the legal-page mechanism from M6 can serve it).
- **Bundle size:** the panel script is about 860 KB (260 KB gzipped) because the shared packages are imported through their barrels. It loads from disk, so this is fine for use; a later pass could split it.
- **Firefox is not built.** No `sidePanel` API there (`sidebar_action` instead) and permissions work differently; it needs a second manifest.
- **Icons are simple placeholders** (a white check on blue), generated, not designed.
- The extension needs a **server you run or trust**; there is no hosted instance.

## Next

PLAN.md's milestones are done. Open items across the project, in the order I would take them: the legal details for the Impressum, a remote and a first release tag (to run the image workflow once), a manual pass of the extension and ZimaOS import, and the parked decisions from earlier reports (a per-IP cap on suggestions, the `decide.ts` outdated-source downgrade, more live injection cases).
