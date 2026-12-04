# Keys: use a dedicated, capped key

EZ-Factcheck is bring-your-own-key. A key is spendable money, so give this tool its own key with a limit, and a lost or leaked key (a lost laptop, a settings code that fell into the wrong hands) costs a known amount instead of your whole balance.

1. **Create a key only for EZ-Factcheck**, one per provider. Revoke it if you stop using the tool or lose a device.
2. **Set a spending limit at your provider.** What exists (as of 2026-12, from the providers' documentation; check the current pages, these change):
   - **OpenRouter:** a key can have its own credit limit, optionally resetting daily, weekly or monthly. Set it when you create the key. <https://openrouter.ai/docs/guides/overview/auth/provisioning-api-keys>
   - **Google (Gemini):** spend caps apply to the project, not to a single key (billing lags by several minutes). Put the key in a project of its own and cap that project, or use prepaid credit. <https://ai.google.dev/gemini-api/docs/billing>
   - **Tavily:** keys can carry a usage limit; see its key-management guide. <https://docs.tavily.com/documentation/best-practices/api-key-management> (We could not confirm the exact options from the documentation; look at what your dashboard offers.)
3. **A typical check costs a few cents.** A limit of a few dollars is plenty.

## Using more than one device

- **Password manager:** the two key fields in Settings are set up so browsers and password managers (Bitwarden, 1Password, the browser's own) can save and fill them. The saved entry is named "EZ-Factcheck <provider>". How well this works differs between managers; it was not tested with a real one here. In the browser extension's side panel many managers do not fill at all: use the settings code below.
- **Settings code:** Settings, "Move settings to another device". It makes a code that is encrypted with a passphrase you choose (PBKDF2-SHA256, 600,000 rounds, then AES-256-GCM), entirely in your browser. Copy it or save it as a file, import it on the other device. The code holds the provider, both keys and the model choices, not your server address. Use the generator or a long passphrase you use nowhere else, send code and passphrase by different routes, and delete the code afterwards. A forgotten passphrase cannot be recovered; just paste the keys again.

Why there are no accounts: see [account-key-sync-research.md](account-key-sync-research.md).
