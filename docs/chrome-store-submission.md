# Chrome Web Store submission: plan and draft texts

**Planning only.** Nothing was registered, paid, uploaded or submitted. Every dashboard step is yours. Store fields, limits and review rules change; everything marked _(check)_ comes from my memory of the Chrome Web Store developer dashboard and policies, not from a page I read today. Check the dashboard when you get there.

The extension's own behaviour is described in `apps/extension/README.md`; the earlier draft of the privacy text is `docs/extension-privacy.md` (this document supersedes its data-use section, see "Two things to decide").

## 1. The package: what to upload

```sh
pnpm install
pnpm --filter @ez-factcheck/extension pack:store
```

This does a clean **production** build (it removes `E2E` from the environment, so the test build with `<all_urls>` can never be packed), then:

- refuses to continue if the manifest has `host_permissions` or `<all_urls>`, if the permission list differs from the five below, if the version is not Chrome-valid or differs from `public/version.json`, if a file named in the manifest is missing, or if source files got in;
- writes `apps/extension/store/ez-factcheck-extension-<version>.zip` (git-ignored) with `manifest.json` **at the zip root**, deterministic bytes, no source maps and no `version.json`;
- reads the zip back and checks the manifest inside it, then prints the file count, size and SHA-256.

Tests: `apps/extension/scripts/pack-store.test.mjs` (the zip writer against the system `unzip`, damaged archives, and each check above). First run produced a 10-file, about 300 KB zip for version 0.1.0.

**Before every upload:** raise `apps/extension/public/version.json` (the store rejects a version that is not higher than the last one, _(check)_), run `pack:store`, upload the zip. Do not zip `dist/` by hand: after a test run it holds the e2e build.

Not checked: that Chrome accepts this exact zip. Do one **Load unpacked** of the unzipped package in a real Chrome (`unzip` it to a new folder), and the manual check list in the extension README, before uploading.

## 2. Two things to decide first (they affect what the listing may say)

**Decided (2026-12-04): a) the honest data-use declaration below is used, and b) the extension section is on the privacy page (section 8 of `#/legal`).**

**a) "Collects nothing" is not accurate, and I recommend not claiming it.** You asked for "none, BYOK, nothing stored". What is true: the _developer_ stores nothing and has no server in the loop by default. But Google's data-use form asks what the _extension_ handles, and the extension does send the text or screenshot of the page the user chose to check, and the user's API keys, off the device to the server address the user entered. A listing that says "no data collected" next to that behaviour is the kind of mismatch that gets an extension rejected, or removed later. The text in section 5 is therefore honest and still short: it declares the two data types, says they go only to the server the user configured, only on a user action, are not stored by us and are not used for anything else. I think that is the stronger position, and it is the same as what the privacy page says. If you disagree, decide it before submitting, not after.

**b) The privacy policy must cover the extension. It now does** (section 8, "Browser-Erweiterung" / "Browser extension": German is binding, English a courtesy translation; the rights section became 9). The text is a template like the rest of the page and wants a qualified reader. Original note: The store needs a privacy policy URL you control. The existing page (`https://facts.sebis.net/#/legal`) is written for the website; QA already noted it does not mention the extension. Add a short section (same data: selected text, page text or screenshot, API keys; sent only to the server address the user configured; extension keeps settings in `chrome.storage.local`; no analytics) and, if you want a clean URL, a path that is not a `#` route. I have not changed the legal text: it is your operator text, and the wording needs your or a lawyer's eye. Tell me and I will draft the section.

## 3. Listing fields (draft, English; German below)

**Name:** EZ-Factcheck _(the manifest name; the store takes it from the manifest)_

**Short description** _(manifest `description`, max 132 characters, check)_: currently
"Check the claims in selected text, a page or a screenshot against reliable sources. Bring your own API key." (107 characters)

**Category** _(check)_: Productivity. Alternative: News & Weather. Pick the one you think readers look under.

**Language:** English, plus German as a second listing language. The manifest itself is English only; localising name and description inside the extension (`_locales/`) is optional and not done.

**Detailed description** (English):

> EZ-Factcheck helps you read critically. Select text on any page, or open the side panel and check the whole page or a screenshot of the visible tab. It separates facts from opinions, checks each fact against a public list of reliable sources, and shows exactly which sentence of which source supports or contradicts it. A claim only gets a verdict if the quoted passage really appears word for word in an allowed source. Otherwise the honest answer is "unverifiable".
>
> How it works with your own accounts: EZ-Factcheck is bring-your-own-key. You enter an EZ-Factcheck server address (your own or one you trust), an API key for an AI model provider (OpenRouter or Google Gemini) and, for checking against sources, a key for a search provider (Tavily or Brave Search) or the address of your own SearXNG instance. The costs of those services are billed to you by them; a typical check costs a few cents. Create dedicated keys with a spending limit.
>
> Privacy: your keys stay on your device (extension storage, never synced). The selected text, page text or screenshot is sent only when you press a check button, and only to the server address you entered. The extension has no analytics, no ads and no tracking, and it never reads your history, your other tabs or your cookies. The server software does not store checked texts.
>
> Important: results come from third-party AI and search services that you chose and pay for. The extension's authors and the server's operator accept no responsibility or liability, to the extent permitted by law, for the accuracy of any AI-generated verdict or for third-party sources. This is not a truth oracle: results can be wrong or out of date. Read the quoted sources yourself.
>
> Open source (MIT): https://github.com/ItsSebis/ez-factcheck

**Detailed description** (German):

> EZ-Factcheck hilft beim kritischen Lesen. Markiere Text auf einer Seite, oder öffne das Seitenpanel und prüfe die ganze Seite oder einen Screenshot des sichtbaren Tabs. Es trennt Tatsachen von Meinungen, gleicht jede Tatsache mit einer öffentlichen Liste verlässlicher Quellen ab und zeigt genau, welcher Satz welcher Quelle sie stützt oder ihr widerspricht. Eine Aussage bekommt nur dann ein Urteil, wenn die zitierte Stelle wörtlich in einer zugelassenen Quelle steht. Sonst lautet die ehrliche Antwort „nicht prüfbar“.
>
> So arbeitet es mit deinen eigenen Konten: EZ-Factcheck ist „Bring your own key“. Du trägst die Adresse eines EZ-Factcheck-Servers ein (deinen eigenen oder einen, dem du vertraust), einen API-Schlüssel eines KI-Anbieters (OpenRouter oder Google Gemini) und, für den Abgleich mit Quellen, einen Schlüssel eines Suchanbieters (Tavily oder Brave Search) oder die Adresse deiner eigenen SearXNG-Instanz. Die Kosten stellen dir diese Dienste selbst in Rechnung; eine Prüfung kostet typischerweise wenige Cent. Lege eigene Schlüssel mit Ausgabenlimit an.
>
> Datenschutz: Deine Schlüssel bleiben auf deinem Gerät (Speicher der Erweiterung, nie synchronisiert). Der markierte Text, der Seitentext oder der Screenshot wird nur gesendet, wenn du eine Prüfen-Schaltfläche drückst, und nur an die Serveradresse, die du eingetragen hast. Die Erweiterung hat keine Analyse, keine Werbung und kein Tracking und liest weder Verlauf noch andere Tabs noch Cookies. Die Serversoftware speichert geprüfte Texte nicht.
>
> Wichtig: Die Ergebnisse stammen von Diensten Dritter (KI und Suche), die du selbst auswählst und bezahlst. Die Autoren der Erweiterung und der Betreiber des Servers übernehmen, soweit gesetzlich zulässig, keine Verantwortung und keine Haftung für die Richtigkeit KI-erzeugter Urteile oder für Quellen Dritter. Das ist kein Wahrheitsorakel: Ergebnisse können falsch oder veraltet sein. Lies die zitierten Quellen selbst.
>
> Open Source (MIT): https://github.com/ItsSebis/ez-factcheck

**Official URL / support / homepage** _(check)_: `https://github.com/ItsSebis/ez-factcheck` for support (issues), `https://facts.sebis.net` as the site. A **contact email** is required in the account and is shown publicly _(check)_; use an address you do not mind being public, and verify it in the dashboard.

**Visibility** _(check)_: I suggest **Unlisted** for the first submission (anyone with the link can install, it is not searchable), so you can test the store-installed build before going Public.

**Price:** free.

## 4. Single purpose and permission justifications

**Single purpose** (one sentence, the dashboard field):

> Check the claims in text you select, in the page you are reading or in a screenshot of the visible tab against reliable sources, using a server and API keys that you provide.

Why this holds up: every permission below serves that one thing (get the text or image, show the result, keep the settings, reach the user's server). No unrelated feature is bundled.

| Permission                  | Justification text (paste)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| --------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `activeTab`                 | Lets the extension read the text of, or take a screenshot of, the one tab the user just acted on (toolbar click or right-click menu). The browser grants it for that tab only, and only until the user leaves the page. Used instead of any broad host access.                                                                                                                                                                                                                                             |
| `scripting`                 | Runs the text-extraction function in that one tab, so the page's main article text can be sent for checking. Used only on the tab granted by `activeTab`, only after a user action, and only with a function packaged inside the extension.                                                                                                                                                                                                                                                                |
| `sidePanel`                 | Shows the results in the browser's side panel, next to the page being checked.                                                                                                                                                                                                                                                                                                                                                                                                                             |
| `contextMenus`              | Adds the entry "EZ-Check this" to the right-click menu for selected text.                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| `storage`                   | Keeps the user's settings (server address, provider and model choices) and API keys on this device in `storage.local` (never `sync`), and hands a selection from the menu to the panel through `storage.session`.                                                                                                                                                                                                                                                                                          |
| `optional_host_permissions` | Not granted at install. When the user types the address of an EZ-Factcheck server, the extension asks the browser for permission to contact **that one address and nothing else**. It is declared as `https://*/*` plus localhost because the user may run the server anywhere (their own domain, a home server, `localhost`); the extension cannot know the address in advance. It is never requested for any site other than the one the user entered, and the extension does not read pages through it. |

No remote code: every script is in the package (Manifest V3 forbids remote code and the extension loads none). No analytics, tracking, advertising or telemetry.

A reviewer will look hardest at `optional_host_permissions` (a wildcard) and `scripting`. The justification above says why a fixed list is impossible; if the review comes back with a question, the fallback is to narrow it to `https://*/*` only and drop the localhost entries (that would remove the "run it on this computer" use, so I would rather argue than cut).

## 5. Privacy practices tab (data-use form)

_(The dashboard has a fixed list of data types and three certifications; check the labels.)_

**Does the extension collect or handle user data?** Yes, in a limited way (see 2a). Declare:

| Data type                                                                                                                                  | Declare? | Why                                                                                                                    |
| ------------------------------------------------------------------------------------------------------------------------------------------ | -------- | ---------------------------------------------------------------------------------------------------------------------- |
| Website content                                                                                                                            | **Yes**  | The selected text, the page's main text or a screenshot of the visible tab, sent when the user presses a check button. |
| Authentication information                                                                                                                 | **Yes**  | The user's own API keys for the model and search providers, kept on the device and sent with each check.               |
| Personally identifiable information, health, financial, location, web history, user activity (clicks, keystrokes), personal communications | No       | Not read, not sent. The extension reads no history, no other tabs, no cookies and logs no activity.                    |

**Where it goes:** only to the EZ-Factcheck server address the user entered, which passes the text on to the AI and search providers the user chose. Nothing goes to the developer's servers, because the developer runs none for the extension.

**Certifications (all three must be true; they are):**

- I do not sell or transfer user data to third parties, outside of the approved use cases. (The data goes to the user's own server and chosen providers, to provide the check the user asked for.)
- I do not use or transfer user data for purposes unrelated to the item's single purpose.
- I do not use or transfer user data to determine creditworthiness or for lending purposes.

**Limited Use statement** (for the field or the privacy policy): _The data is used only to provide the check the user asked for. It is not used for advertising, profiling or any other purpose, and it is not stored by the extension beyond the user's own settings on their device._

**Privacy policy URL:** see 2b. The extension section exists now (see 2b), but only after the next deploy is it live at `https://facts.sebis.net/#/legal`; do not submit before checking that page.

## 6. Review notes (for the store reviewer, a separate private field _(check)_)

The extension does nothing without an EZ-Factcheck server and API keys, so the reviewer needs both. Suggested text:

> Server for review: https://facts.sebis.net. In the side panel: Settings, enter the server address, press "Save and allow" (Chrome asks to let the extension contact that one address). Provider: OpenRouter, API key: [a dedicated review key with a spending limit, see below]. Search key (optional): [a dedicated Tavily key]. Test: open any news article, click the toolbar icon, press "Check this page"; or select a sentence, right-click, "EZ-Check this". The extension requests no host access at install; the only host permission is the one address the user enters.

**Decision for you:** the reviewer needs working keys, which are yours and cost money. Create **new** keys only for this: an OpenRouter key with a $2 to $5 credit limit, and a Tavily key (the free tier is enough). Put them only in this private field, and revoke them after the review. I will not create or hold them.

## 7. Screenshots and promo images (not made; need a real browser capture)

I can render the side panel in my test Chromium, but it shows as a plain tab there, not inside Chrome's real side panel, and the right-click menu cannot be captured in automation. A final capture should be done by you in real Chrome. What the store wants _(check the current sizes)_:

| Asset              | Size                                                    | Required?         | Suggested content                                                                                                                                                                                                                                                                                                              |
| ------------------ | ------------------------------------------------------- | ----------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Screenshots        | 1280x800 (or 640x400), PNG or JPEG, at least 1, up to 5 | **Yes**           | 1. A news article with the panel open and verdicts showing (true, false, unverifiable) with the disclaimer box visible. 2. The right-click menu "EZ-Check this" on selected text. 3. A result with an opinion expanded ("how to weigh it") and a source passage. 4. Settings: server, keys, search provider. 5. The German UI. |
| Small promo tile   | 440x280                                                 | **Yes** _(check)_ | The shield-and-check icon on the brand blue `#0d3186`, the name "EZ-Factcheck" and one line ("Check claims against reliable sources").                                                                                                                                                                                         |
| Marquee promo tile | 1400x560                                                | Optional          | Same, wider.                                                                                                                                                                                                                                                                                                                   |
| Store icon         | 128x128                                                 | Yes               | Already in the package (`icon-128.png`, from the brand icon).                                                                                                                                                                                                                                                                  |

Hints for the capture: use a real, public article (not a made-up one) with permission-free text; blur or avoid any real personal key in Settings (the key field is masked anyway); capture at 1280x800 browser size or crop to it; use a result you ran for real, so the verdicts are real.

**The two promo tiles are made:** `assets/store/promo-small-440x280.png` and `assets/store/promo-marquee-1400x560.png` (8-bit PNG, no alpha, brand blue, English text; rebuild with `bash scripts/make-store-assets.sh`). Draft screenshots from my test browser are not made.

## 8. Your checklist (nothing here is done)

1. Chrome Web Store developer account: Google account, 2-Step Verification on, one-time registration fee (you said $5 _(check)_), a verified contact email, and the trader/non-trader declaration for the EU _(check; the dashboard asks, and as a hobby publisher you will have to pick one honestly)_.
2. Decide 2a and 2b; add the extension section to the privacy page.
3. Create the capped review keys (section 6).
4. `pack:store`, unzip into a new folder, **Load unpacked** it in real Chrome, run the README's manual check.
5. Capture screenshots, make the promo tile.
6. Upload the zip, fill the listing from sections 3 to 6, choose Unlisted, submit for review. Reviews can take days; a rejection comes with a reason you can answer.
7. Install from the store link on a clean profile and repeat the check.

## 9. Not verified

The dashboard's current field names, size limits, categories, the fee, the unlisted option, the review-notes field, whether `optional_host_permissions: https://*/*` is accepted without questions, and the exact certification wording are from memory. The zip's acceptance by Chrome is untested (see section 1). Nothing was uploaded.
