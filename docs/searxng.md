# SearXNG as the search provider (optional, self-hosted)

SearXNG is a free metasearch engine you run yourself. EZ-Factcheck can use your own instance as the search step, next to Tavily and Brave Search. Choose **SearXNG (self-hosted)** under Settings, enter the address of your instance, and (only if a proxy in front of it asks for one) an access key.

**Status: built, unit-tested, and run once against a real instance** (the official `searxng/searxng` Docker image, started locally on 2026-12-04, with your OpenRouter key for the models). What that run showed:

- With the default settings the JSON format is off and the instance answers **403**, exactly as described below; after adding `json` it answers.
- The `site:` terms worked: 10 of 10 results were on the source list, against 6 of 10 without them (the open web mostly returns unlisted sites).
- Engines do get blocked: during one full check DuckDuckGo hit a CAPTCHA, and the answer listed it in `unresponsive_engines` as `["duckduckgo", "CAPTCHA"]`; the check noted it in the result. That check ended with both claims "unverifiable", so the quality warning above is not theoretical.
- An instance whose engines cannot reach the internet (started with a broken DNS) answered with no results and every engine in `unresponsive_engines`: reported as an error naming the engines, in Settings' Test key and in the check.
- A server without `SEARXNG_ALLOW_PRIVATE` refused the local address before connecting.

It is one instance, one afternoon, a few queries: not a measure of how SearXNG performs over time. `evals/src/probe-searxng.ts` repeats the first two checks against your instance in one command.

## What you get, and what you give up

|                               | Tavily / Brave Search                     | SearXNG                                                                                                 |
| ----------------------------- | ----------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| Cost                          | per search (about $0.008 / $0.005)        | free (you pay for the machine and your time)                                                            |
| Service level                 | a company's service                       | whatever you run: no guarantee                                                                          |
| Where results come from       | their own index                           | Google, Bing and others, asked on your behalf; they can rate-limit or CAPTCHA your instance at any time |
| Ranking                       | their own relevance ranking               | merged results of your configured engines, no relevance ranking of its own                              |
| Page text for the quote check | Tavily: ranked page text; Brave: excerpts | short excerpts only                                                                                     |
| Account / card                | key needed (Brave: card needed)           | none                                                                                                    |

Practical effect: more claims may end as "unverifiable", and quality can drop in the middle of a session without any error from your instance. To not hide that, EZ-Factcheck reads the list of engines that did not answer (`unresponsive_engines`) from every reply:

- **Some engines failed, results still came back:** the check goes on, and the result carries a note: "Some search engines behind your SearXNG instance did not answer (...): the search may have been incomplete."
- **Everything failed and nothing came back:** it is reported as an error for that claim ("the instance found nothing because its search engines did not answer: google (CAPTCHA), ..."), never as "no source exists". Rate limits are retried a couple of times.
- **Test key** in Settings sends one real search to your instance, so a missing `json`, a wrong address or blocked engines show up there first.

## Set up your instance (the part that is yours)

1. Run SearXNG (their documentation has Docker and other installs: <https://docs.searxng.org/admin/installation.html>). For example with Docker, with a settings folder:

   ```sh
   docker run -d --name searxng -p 8080:8080 -v "$PWD/searxng:/etc/searxng" searxng/searxng
   ```

2. In `settings.yml`, **enable the JSON format**; by default only `html` is on, and a request for JSON gets `403`:

   ```yaml
   search:
     formats:
       - html
       - json
   ```

3. If your instance has the bot limiter on (`server.limiter: true`), API-style requests from our server can be blocked. For a private instance, turn it off; for a public one, configure the limiter's allow list or put an authenticating proxy in front and enter its key as the access key (sent as `Authorization: Bearer ...`).
4. Choose engines that work for you (general web search in the language of your texts). Engines that need many requests get blocked fastest.

## Why a visitor-supplied address needs care, and what is enforced

Your browser sends the instance address to the EZ-Factcheck server with each check, and the **server** connects to it. A server that fetched any address a visitor typed could be used to reach machines on its own network. So:

- The server connects only to **public** addresses, checked at connect time like the link input (no localhost, no 10.x/192.168.x/172.16.x, no cloud metadata address, no DNS tricks), only **https** on the internet, and only ports 80, 443, 8080, 8443 and 8888. No user name or password, no query string or fragment in the address.
- An instance on **your own network or localhost** works only if the server's operator sets `SEARXNG_ALLOW_PRIVATE=true`. Do that only for a server that nobody but you can reach (your home server running both EZ-Factcheck and SearXNG). With it on, the server will connect to any address a client names, including internal ones.
- On **Cloudflare Workers** SearXNG is not available (Workers cannot do the connect-time check); Settings says so and the choice is disabled.
- The address and the access key are never put into an error message or a log line.

## What is sent where

The search queries (derived from your text) go to the SearXNG address you entered, and from there to the engines you configured. The privacy text says so. The EZ-Factcheck server does not store the address.

## Checking it against your instance

```sh
SEARXNG_URL=http://localhost:8080 pnpm --filter @ez-factcheck/evals exec tsx src/probe-searxng.ts "Arbeitslosenquote Deutschland 2023"
```

It makes two searches (with and without the `site:` terms) and prints how many results came back, how many are on the source list, and which engines did not answer. That shows whether your engines honour `site:` (the adapter groups the first 8 domains of the source list as `(site:a OR site:b ...)`; engines differ in how well they obey that) and how much of the list is reachable.

## Not verified

How well it works over days with your engine selection, how often engines get blocked in practice, the instance behind a proxy with an access key (the Bearer header is unit-tested only), the bot limiter (`server.limiter`) on, and a public https instance (only a local one was tried).
