# EZ-Factcheck browser extension (Chrome, Manifest V3)

A thin client of the same backend as the website: a side panel with the shared result view, a right-click entry **EZ-Check this** for selected text, **Check this page** (the page's main text), and **Check a screenshot of the tab**. Your API keys stay in the extension's local storage (`chrome.storage.local`, never `sync`). To use the same keys on another device, Settings can make a passphrase-encrypted code (see [docs/api-keys.md](../../docs/api-keys.md)); password-manager filling mostly does not work inside a side panel.

## Install it (unpacked)

```sh
pnpm install
pnpm --filter @ez-factcheck/extension build        # writes apps/extension/dist
```

In Chrome: `chrome://extensions`, turn on **Developer mode**, **Load unpacked**, choose `apps/extension/dist`. Needs Chrome 116 or newer (side panel API).

Then click the toolbar icon, open **Settings**, enter the address of an EZ-Factcheck server (your own, see `docs/deploy-proxmox.md`; `http://localhost:8788` works for one on this computer), press **Save and allow** (Chrome asks to let the extension talk to that one address), and add your provider key and, for source checking, a search key (Tavily or Brave Search) or the address of your own SearXNG instance (pick the search provider in Settings; SearXNG needs a server that can reach it, see [docs/searxng.md](../../docs/searxng.md)).

## Store package

`pnpm --filter @ez-factcheck/extension pack:store` builds the production extension, checks it against the store listing's permission list and writes `store/ez-factcheck-extension-<version>.zip` with `manifest.json` at the root. Plan and listing texts: [docs/chrome-store-submission.md](../../docs/chrome-store-submission.md). Raise `public/version.json` before every upload.

## Permissions

`activeTab`, `scripting`, `sidePanel`, `contextMenus`, `storage`. **No host access at install.** The server you enter is requested as an optional permission for exactly that address. The list is pinned by a test (`src/extension.test.ts`). Store text: `docs/extension-privacy.md`.

## How it works

- **Selected text:** the background script adds the menu entry, opens the panel, and passes the selection to it through `chrome.storage.session`. The "Check selected text" button reads the selection of the active tab instead.
- **Page:** the panel injects `extract.js` into the active tab (allowed by `activeTab`), which finds the main content with Readability (the same library the server uses for links) and falls back to the biggest block without navigation, ads and footers. It works on a copy; the page is not changed. Text is cut at a paragraph boundary at 8,000 characters and the panel says so.
- **Screenshot:** `captureVisibleTab`, scaled down in the panel with the website's code, sent as an image.
- **Shared code:** `packages/ui` (result view, settings form, API client, progress, translations) and `packages/core`. The panel is built with Vite; `extract.js` and the service worker are separate bundles.

## Tests

```sh
pnpm --filter @ez-factcheck/extension test      # unit tests: permissions, server address, storage, page extraction, background
pnpm --filter @ez-factcheck/extension e2e       # real Chromium with the extension loaded, against the fake backend
```

The browser test uses a **test build** (`build:e2e`) that adds `host_permissions: ["<all_urls>"]`, because automation cannot click the toolbar icon (which grants `activeTab`) or the permission prompt. That means the real permission flow, the right-click menu and the side panel opening are **not** exercised by the browser test: the panel runs as a normal tab there, and the menu handler is tested with a stand-in for the chrome API. Check those by hand once (below).

## Manual check before publishing

1. Load unpacked, click the icon: the panel opens on the right.
2. Settings: enter the server, accept the permission prompt, add keys. Close and reopen the browser: they are still there.
3. Open an article, click the icon, **Check this page**: claims and opinions of the article appear, not the menu or ads.
4. Select a sentence in a tweet or post, right-click, **EZ-Check this**: the panel opens and checks it.
5. **Check a screenshot of the tab** on a page with text.
6. `chrome://extensions`, Details: no "access to all sites" is listed; "Site access" shows only your server.

## Firefox

Not built. Firefox has no `sidePanel` API (it uses `sidebar_action`) and handles optional host permissions and `activeTab` differently. Doable as a follow-up with a second manifest; the shared code does not depend on Chrome.

## Limits

- The page button reads only the top frame; the right-click menu covers selections inside frames.
- Pages that the browser forbids to extensions (`chrome://`, the Chrome Web Store, other extensions) give a clear message.
- Single-page apps that load their text late may need a moment before **Check this page** sees it.
- Packaging for the store (a zip of `dist`) and the listing are yours to submit; nothing has been uploaded.
