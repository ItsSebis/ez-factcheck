# Keys: use a dedicated, capped key

EZ-Factcheck is bring-your-own-key. A key is spendable money, so give this tool its own key with a limit, and a lost or leaked key (a lost laptop, a settings code that fell into the wrong hands) costs a known amount instead of your whole balance.

1. **Create a key only for EZ-Factcheck**, one per provider. Revoke it if you stop using the tool or lose a device.
2. **Set a spending limit at your provider.** What exists (as of 2026-12, from the providers' documentation; check the current pages, these change):
   - **OpenRouter:** a key can have its own credit limit, optionally resetting daily, weekly or monthly. Set it when you create the key. <https://openrouter.ai/docs/guides/overview/auth/provisioning-api-keys>
   - **Google (Gemini):** spend caps apply to the project, not to a single key (billing lags by several minutes). Put the key in a project of its own and cap that project, or use prepaid credit. <https://ai.google.dev/gemini-api/docs/billing>
   - **Brave Search:** the dashboard shows usage per plan; prepaid credit is the hard stop (a card is needed to subscribe, even for the free monthly credit). We have not confirmed a per-key limit. <https://api-dashboard.search.brave.com/documentation/pricing>
   - **Tavily:** keys can carry a usage limit; see its key-management guide. <https://docs.tavily.com/documentation/best-practices/api-key-management> (We could not confirm the exact options from the documentation; look at what your dashboard offers.)
3. **A typical check costs a few cents.** A limit of a few dollars is plenty.

## Search provider: Tavily, Brave or SearXNG

Settings has a **Search provider** choice. Tavily is the default; Brave Search and your own SearXNG instance are optional alternatives (SearXNG: free but self-run and less predictable, see [searxng.md](searxng.md)). Keys are not interchangeable: pick the provider whose key you pasted.

|                                                     | Tavily                                                             | Brave Search                                                                                                     |
| --------------------------------------------------- | ------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------- |
| Price (as of 2026-12, from their pages, check them) | pay as you go, about $0.008 per credit; 1,000 free credits a month | prepaid, $5 per 1,000 requests ($0.005 each); $5 free credit a month                                             |
| Credit card to start                                | **not needed**                                                     | **required**, even for the free credit                                                                           |
| Page text for the quote check                       | relevance-ranked page content                                      | short description plus up to 5 extra excerpts                                                                    |
| Restricting results to the source list              | by domain list in the request                                      | by `site:` terms in the query, about the first 25 domains of the list fit (query limit 600 characters, 75 words) |

What that means in practice: with Brave a check is a little cheaper per search but verifies fewer quotes, so more claims may end as "unverifiable". It was run against the real service once on 2026-12-04 (see below); treat it as experimental until it has had more use. Which provider you use is sent to this server with each check, like the keys (header `X-Search-Provider`), and is part of the settings code.

**What the first live run showed (one query, one 4-claim text, so a data point, not a benchmark):** the `site:` terms did restrict the results to listed domains (10 of 10 hits were on the list); a full check cost 5 Brave requests ($0.025) and gave 2 decisive verdicts (a false and a true, with sources) plus 2 unverifiable. One claim that Tavily had confirmed in an earlier run (the 2023 unemployment rate) ended unverifiable with Brave after the second review withdrew a verdict, which fits the shorter excerpts. `extra_snippets` made no difference to the excerpt length on the plan used.

## Using more than one device

- **Password manager:** the two key fields in Settings are set up so browsers and password managers (Bitwarden, 1Password, the browser's own) can save and fill them. The saved entry is named "EZ-Factcheck <provider>". How well this works differs between managers; it was not tested with a real one here. In the browser extension's side panel many managers do not fill at all: use the settings code below.
- **Settings code:** Settings, "Move settings to another device". It makes a code that is encrypted with a passphrase you choose (PBKDF2-SHA256, 600,000 rounds, then AES-256-GCM), entirely in your browser. Copy it or save it as a file, import it on the other device. The code holds the provider, both keys and the model choices, not your server address. Use the generator or a long passphrase you use nowhere else, send code and passphrase by different routes, and delete the code afterwards. A forgotten passphrase cannot be recovered; just paste the keys again.

Why there are no accounts: see [account-key-sync-research.md](account-key-sync-research.md).
