# Deploy on Cloudflare Workers

> Tested here: the Worker bundles (`wrangler deploy --dry-run`) and runs in the local `workerd` runtime (`wrangler dev --local`): health, static files, share links on KV, and a **full real check with streaming progress** using only per-request keys. **Not tested: an actual deploy to Cloudflare's network.** Treat the first deploy as the test, and read "What differs" first.

`apps/api/wrangler.jsonc` makes `apps/api/src/worker.ts` the Worker and `apps/web/dist` its static assets. The Worker runs only for `/api/*`; the web app is served by Cloudflare directly.

## Cost and plan

Use the **Workers Paid plan** for anything beyond trying it out. A check runs for 20 to 60 seconds and makes many provider calls; the free plan's CPU, duration and subrequest limits are too small for that. Check Cloudflare's current limits and prices yourself; they change. Set a **spending limit** in the dashboard. Keys are the visitors', so provider costs are theirs; only Cloudflare's usage is yours.

## Deploy

```sh
pnpm install
pnpm --filter @ez-factcheck/web build          # the Worker serves this folder
cd apps/api
pnpm exec wrangler kv namespace create SHARE_KV   # copy the id it prints into wrangler.jsonc
pnpm exec wrangler deploy
```

Optional settings go in `vars` in `wrangler.jsonc` (plain text) or are set as secrets (`wrangler secret put ADMIN_TOKEN`). Operator details for the Imprint: `wrangler secret put LEGAL_JSON` (paste the JSON from `config/legal.example.json`, filled in), or add it under `vars`.

## Automatic deploys (GitHub Actions)

`.github/workflows/deploy-cloudflare.yml` deploys the Worker with `wrangler deploy`.

> Tested here: the workflow file parses, and its shell steps (the "only on main" check, the "do we have secrets" gate, the secret sync) were run locally against stand-ins. The build and `wrangler deploy --dry-run` it runs are the same ones tested above. **It has not run on GitHub and has never deployed to Cloudflare.**

**When it runs: on a release tag (`v*.*.*`), or by hand** (Actions tab, "Deploy to Cloudflare Workers", "Run workflow"; pick a tag to redeploy it, which is also the rollback). The tradeoff against deploying on every push to `main`:

|          | Every push to `main`                                                                                               | Release tag (chosen)                                                          |
| -------- | ------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------- |
| Speed    | Live minutes after a merge                                                                                         | One extra step: tag it                                                        |
| Risk     | A bad merge, or a docs-only change, goes straight to a public site that handles people's API keys, with no staging | Only commits you chose, after CI on `main` was green                          |
| Version  | Site is "whatever main is"                                                                                         | Same version as the Docker image (`v0.1.0` is both), easy to say what is live |
| Rollback | Revert and push, or `wrangler rollback`                                                                            | Run the workflow on the previous tag, or `wrangler rollback`                  |

The deploy is public and cannot be undone for the people who used it meanwhile, so the extra step is cheap insurance. It also refuses a tag whose commit is not on `main`, runs typecheck and tests again, and bundles the Worker (`--dry-run`) before anything is sent.

**Without the two Cloudflare secrets it only builds, tests and dry-runs, then stops with a notice. It does not deploy.** It also stops with an error if `wrangler.jsonc` still has the KV placeholder.

### One-time setup (do these once, in this order)

1. **Cloudflare account and plan.** Sign up or log in at <https://dash.cloudflare.com>. For real use, take the Workers Paid plan (dashboard: _Workers & Pages_ > _Plans_; or _Billing_). Under _Billing_ > _Notifications_ set a usage alert. Cloudflare's menus move now and then; if a label differs, search the dashboard for it.
2. **Register your workers.dev subdomain.** _Workers & Pages_ > _Overview_ shows "Your subdomain" or asks you to pick one. Do this now: in CI wrangler cannot answer the prompt and the first deploy would fail. The site will be `https://ez-factcheck.<your-subdomain>.workers.dev`.
3. **Find the Account ID.** _Workers & Pages_ > _Overview_: "Account ID" in the right-hand column (also in the dashboard URL after `dash.cloudflare.com/`, and printed by `pnpm exec wrangler whoami`). It is an identifier, not a password, but keep it in the secret anyway.
4. **Create the KV namespace for share links** (on your computer, once):
   ```sh
   pnpm install
   cd apps/api
   pnpm exec wrangler login                      # opens a browser
   pnpm exec wrangler kv namespace create SHARE_KV
   ```
   Paste the printed `id` into `kv_namespaces` in `apps/api/wrangler.jsonc` (replacing `REPLACE_WITH_KV_NAMESPACE_ID`), commit and push. The id is not secret.
5. **Create the API token.** <https://dash.cloudflare.com/profile/api-tokens> > _Create Token_ > _Create Custom Token_:
   - Token name: `ez-factcheck github deploy`
   - Permissions: **Account** > **Workers Scripts** > **Edit** (nothing else: creating the KV namespace was done by you in step 4 with `wrangler login`)
   - Account Resources: _Include_ > _your account_ only
   - Leave Zone Resources empty (not needed for workers.dev). Optionally set an expiry date.
   - _Continue to summary_ > _Create Token_ and **copy the token now**, it is shown once.
     If the first deploy fails with an authentication or permission error, the message names what is missing; add exactly that, nothing broader.
6. **Add the secrets in GitHub.** Repository > _Settings_ > _Secrets and variables_ > _Actions_ > _New repository secret_:

   | Name                    | Value                                                                          | Needed                                                                             |
   | ----------------------- | ------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------- |
   | `CLOUDFLARE_API_TOKEN`  | the token from step 5                                                          | yes                                                                                |
   | `CLOUDFLARE_ACCOUNT_ID` | the Account ID from step 3                                                     | yes                                                                                |
   | `LEGAL_JSON`            | the whole content of your `config/legal.json`                                  | for the Imprint on the Worker; without it `/#/legal` shows the placeholder warning |
   | `ADMIN_TOKEN`           | a long random string (`openssl rand -hex 32`), only if you want the admin page | optional                                                                           |

   Under _Variables_ (not secrets), optionally add `DEPLOY_URL` = `https://ez-factcheck.<your-subdomain>.workers.dev` to get a health check after each deploy.

7. **Protect the trigger** (recommended): anyone who can push a `v*` tag can deploy. _Settings_ > _Rules_ > _Rulesets_ > new _tag_ ruleset for `v*` that restricts creation to admins, and/or _Settings_ > _Environments_ > `production` > _Required reviewers_ so a person approves each deploy. The workflow uses an environment called `production`; GitHub creates it on first run.

### Deploy

```sh
git tag -a v0.1.1 -m "..." && git push origin v0.1.1
```

or run the workflow by hand. Then open the site, check `/api/health`, `/#/legal` and one real check with your own keys. Worker secrets set by the workflow persist across deploys; rotate them by changing the GitHub secret and re-running.

`WRANGLER_SEND_METRICS` is set to `false` in the workflow.

## What differs from the Docker image

- **No SearXNG.** A user's SearXNG address needs the same connect-time check as link input; the choice is disabled in Settings on Workers.
- **No link input.** The SSRF guard checks the resolved address at connect time, which Workers cannot do. Without it, a link check answers "This server cannot fetch web pages", and text and screenshots work as usual. Cloudflare blocks requests to its own and to private networks itself, but that is not the same protection, so it stays off until someone has verified it.
- **Rate limits and the claim cache are per isolate** (in memory): they reset when an isolate is replaced, and different isolates do not share them. Use Cloudflare's rate limiting for real protection: a rate limiting rule on `/api/check` and `/api/share` in the dashboard (WAF, Rate limiting rules), or the Workers rate limiting binding (commented in `wrangler.jsonc` as a todo, not wired). The visitor's address comes from `cf-connecting-ip`; leave `TRUSTED_PROXY_HOPS` at 0.
- **Share links live on KV**: they appear in other regions with a delay of up to a minute, and KV keeps an entry for at least 60 seconds. The suggestion queue (`SUGGEST_SOURCES`) is best-effort on KV: two writers at the same moment can overwrite each other.
- **Admin:** `ADMIN_TOKEN` works; Cloudflare Access in front of `/admin` and `/api/admin/*` is the stronger option.

## Logs and privacy

Request headers carry the visitors' API keys. **Workers Logs is switched off** in `wrangler.jsonc` on purpose. If you turn it on (or Logpush, or `wrangler tail` sharing), check in the dashboard exactly what it records per request, and never enable anything that records headers or bodies. The app's own log lines (`console.log` of fixed-shape events) contain no text, keys or addresses.

The privacy page must say that traffic passes through Cloudflare (set `hosting` in the legal details to e.g. `Cloudflare, Inc. (Workers)`); Cloudflare sees addresses and request contents as the network operator.

`wrangler` sends anonymous usage telemetry by default; set `WRANGLER_SEND_METRICS=false` to turn it off.
