# Disclaimer audit (2026-12-04)

Required: a clear, visible statement, in German and English, that (a) verdicts and search results come from third-party model and search providers the user chose and pays for (BYOK), (b) the operator takes no responsibility or liability for AI-generated verdicts or third-party source content, (c) this is not a truth oracle.

## Found

| Place                        | Before                                                                                                             |
| ---------------------------- | ------------------------------------------------------------------------------------------------------------------ |
| Result page                  | (c) only, as small grey text at the very bottom, below Limitations. (a) and (b) absent. Nothing near the verdicts. |
| Landing page                 | None.                                                                                                              |
| Settings                     | "Costs are billed by your provider" only.                                                                          |
| About                        | (c) in the Limits list; privacy list says providers receive the text. No (a) as a disclaimer, no (b).              |
| Imprint and privacy page     | Data-protection text only. No disclaimer section.                                                                  |
| Markdown export, share image | (c) in one sentence only.                                                                                          |
| Extension panel              | Privacy line in Settings only. Result view inherited the same bottom note.                                         |

## Changed

- `Disclaimer` component in `packages/ui` with three variants, one text source (`disclaimer.*` keys in `en.json` and `de.json`):
  - **box**: amber block with a heading, at the top of every result, before the summary and the first verdict (web, shared links, extension; prints too);
  - **list**: the three points, used under their own headings on About and on the Imprint page;
  - **compact**: one line ("AI-generated with your own provider keys, without warranty. Not a truth oracle: results can be wrong.") plus a link to the full text, on the landing page, in Settings (web and extension) and in the extension panel before any result.
- The bottom note of the result keeps its text and now also carries the short line.
- The Markdown export and the share image now include the short line.
- About: new section "Responsibility and disclaimer" (the three points, plus: being on the source list is no endorsement, provider costs are billed by the providers).
- Imprint page: new section "Disclaimer (Haftungsausschluss)" with the three points and a "third-party content and links" paragraph.
- The wording says "to the extent permitted by law" and that liability which cannot be excluded stays untouched. It is not legal advice; have it read by someone qualified before relying on it.
- The extension store draft has a disclaimer paragraph for the long description.

## Tests

- ui: the box is on the result before the first claim and says all three things, in both languages; list and compact variants; the Markdown export has it; every `disclaimer.*` key exists in both languages and is not a copy of the English text.
- web unit: About (EN and DE) and the landing text.
- web browser: on a real check the box is visible, in the checked text's language, and above the first verdict; landing, Settings, About and Imprint show it in both languages; axe passes in light and dark, desktop and phone.
- extension browser: the compact line in the panel and in Settings, the box on a checked page, axe in light and dark.

## Not changed

- The German UI mixes "du" (web) and "Sie" (shared settings text). Pre-existing; the new text uses "du".
