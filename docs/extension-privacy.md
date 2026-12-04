# Browser extension: store listing and privacy text (draft)

> Superseded for the store submission by [chrome-store-submission.md](chrome-store-submission.md): its data-use section there says "website content" and "authentication information" are handled (sent to the user's own server), instead of "nothing". Read that first.

For the Chrome Web Store "Privacy practices" tab and the listing. A draft for you to check against the server you actually point it at; it is not legal advice. Replace the placeholders in square brackets.

## Single purpose (one sentence)

Check the claims in text you select, a page you are reading or a screenshot of the visible tab against reliable sources, using a server and API keys you provide.

## Short description (max 132 characters)

Check claims in selected text, a page or a screenshot against reliable sources. Bring your own API key; nothing is stored.

## Disclaimer for the long description

Add this paragraph to the listing's long description (the panel itself shows the same message before and after every check):

> Results are produced by an AI model and a search service that you choose and pay for with your own API keys. The extension's authors and the server's operator accept no responsibility or liability, to the extent permitted by law, for the accuracy of any AI-generated verdict or for third-party sources. This is not a truth oracle: results can be wrong or out of date.

## Permission justifications

| Permission               | Why it is needed                                                                                                                                                              |
| ------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `activeTab`              | Read the text of, or take a screenshot of, the tab you just acted on (toolbar click or right-click menu). Granted by the browser for that tab only, until you leave the page. |
| `scripting`              | Run the text-extraction function in that tab, so the page's main text can be sent for checking. Used only on the tab granted by `activeTab`.                                  |
| `sidePanel`              | Show the results in the browser's side panel.                                                                                                                                 |
| `contextMenus`           | Add the "EZ-Check this" entry to the right-click menu for selected text.                                                                                                      |
| `storage`                | Keep your settings and API keys on this device (`storage.local`, never `sync`), and pass a selection from the menu to the panel (`storage.session`).                          |
| Optional host permission | Not granted at install. When you enter the address of an EZ-Factcheck server, the extension asks for permission to contact that one address and nothing else.                 |

No remote code is loaded. The extension contains no analytics, tracking, advertising or telemetry.

## Data use disclosures

- **What is collected and sent:** only when you start a check, the selected text, the page text or the screenshot is sent, together with your API keys, to the EZ-Factcheck server address you entered. That server passes the text on to the model provider and search provider you chose (for example OpenRouter or Google Gemini, and Tavily, Brave Search or the SearXNG instance whose address you entered). It does not read anything else from your browsing: no history, no tabs list, no other pages, no cookies.
- **What is stored on your device:** the server address, your provider and model choices and your API keys, in the extension's local storage. They are not synced to any account and are deleted when you remove the extension or press "Remove keys". A text selected through the right-click menu waits in session memory until the panel takes it.
- **Settings code (optional):** Settings can make an encrypted code (PBKDF2-SHA256 and AES-256-GCM, passphrase chosen by you) for moving the provider, keys and model choices to another device. It is made inside the panel and is not sent anywhere; the extension does not keep it.
- **What is stored on the server:** nothing by default. The software does not store checked text. If you create a share link on the website, the result is stored there, as described on that server's privacy page: [link to the server's privacy page].
- **Not sold, not shared for any other purpose, not used for creditworthiness or lending.**
- **Limited use:** the data is used only to provide the check you asked for.

## Privacy policy link

[URL of the privacy page of the server you run, e.g. https://your-domain/#/legal]. If you publish the extension, it needs a privacy policy URL that you control; the operator details (name, address, email) are the ones on that page.

## Review notes (for the store reviewer)

The extension needs an EZ-Factcheck server and API keys of the reviewer's own to do anything: enter the server address and a provider key in Settings. A server for review: [URL]. Test: open any article, click the toolbar icon, press "Check this page".

## What I could not verify here

The Chrome Web Store fields and policies change; check them when you submit. The wording above follows the current "single purpose", "permission justification" and "limited use" structure as I know it, and has not been submitted anywhere.
