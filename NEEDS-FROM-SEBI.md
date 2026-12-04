# What I need from you to continue M2

The key-free parts of M2 are done (source policy draft, verbatim check, `decide.ts`, scoring).
The rest of M2 talks to real services, so it needs a few things only you can provide.
Work through the steps in order. Steps 1 to 3 block me. Steps 4 to 6 are small decisions.
Nothing here needs coding skills.

**Time needed:** about 20 to 30 minutes in total.
**Cost:** Tavily (and Gemini, if you add it) have free tiers that should be enough. Brave Search is the alternative search provider: cheaper per request, but it needs a credit card on file even for its free credit. OpenRouter needs a few dollars of credit.
Details change often, so check each vendor's own pricing page before you pay for anything.

---

## Step 1: Review the source list (blocks merging M2)

The file is `config/sources.yaml`. It decides which websites may be cited as evidence. This is the most important file in the project, so PLAN.md requires your review.

1. Open `config/sources.yaml` in your editor.
2. For each entry, check three things: the **tier** (1 primary, 2 fact-checker/wire, 3 context only), the **region**, and whether you agree with the **rationale**.
3. Click a few of the `evidence:` links. I wrote them from memory and have **not** verified them. Fix or delete any that are wrong. If I got the IFCN status of a fact-checker wrong, the entry has to go or move to Tier 3.
4. Decide on these open questions and write your answers in the "My answers" box at the bottom of this file:
   - **German newspapers** (`zeit.de`, `sueddeutsche.de`, `faz.net`, `spiegel.de`) are marked "REVIEW". Keep, drop, or add others?
   - **Candidates I did not enable** are in the comments of the file. Do you want any of them: dpa-Faktencheck, mimikama.org, br.de Faktenfuchs, or specific ministries?
   - **Blocklist.** I only listed clear cases (Russian state media banned in the EU, Infowars, NaturalNews, anonymousnews.org). The politically contested German sites (e.g. compact-online.de, epochtimes.de, tichyseinblick.de, nachdenkseiten.de, reitschuster.de) are NOT on it. Blocking any of them is your call. A blocklist entry needs a rationale and an evidence link too.
5. You can edit the YAML directly. After editing, run `pnpm test` in the repo folder. It validates the file and tells you if something is wrong, like a missing evidence link.

---

## Step 2: Create the API keys (blocks the live test runs)

I need these keys to run the golden-set evals against two different endpoints (the M2 acceptance test). They are only used on your machine, by me, for development. The running app never uses them, because users bring their own keys.

| Service                       | What it is for                                       | Sign up                                | Key name for `.env`  | Required?                                                                                                                                              |
| ----------------------------- | ---------------------------------------------------- | -------------------------------------- | -------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **Tavily**                    | web search (the first search adapter)                | https://app.tavily.com                 | `TAVILY_API_KEY`     | Yes                                                                                                                                                    |
| **OpenRouter**                | LLM endpoint #1 (serves many models)                 | https://openrouter.ai/keys             | `OPENROUTER_API_KEY` | Yes                                                                                                                                                    |
| **Google Gemini** (AI Studio) | optional LLM endpoint #2 (OpenAI-compatible)         | https://aistudio.google.com/apikey     | `GEMINI_API_KEY`     | Optional. Without it I test two different models on OpenRouter; PLAN.md asks for two endpoints, so add Gemini before M2 is declared done               |
| **Brave Search**              | alternative search adapter (built, not yet run live) | https://api-dashboard.search.brave.com | `BRAVE_API_KEY`      | Optional. **Needs a credit card even for the free monthly credit**, unlike Tavily. Needed once to run `evals/src/probe-brave.ts` and judge the adapter |

How to get each one:

1. **Tavily:** sign up, then copy the key from the dashboard. It starts with `tvly-`. The free tier needs no credit card.
2. **OpenRouter:** sign up, add a few dollars of credit under "Credits", then create a key under "Keys". It starts with `sk-or-`.
3. **Gemini (optional):** open Google AI Studio with your Google account and click "Create API key". It starts with `AIza`.
4. **Brave Search (optional):** sign up at the API dashboard, subscribe to the **Search** plan (prepaid, $5 per 1,000 requests, with $5 of free credit each month; a credit card is required to subscribe, to prevent abuse), then create a key in the dashboard. The key's format is not stated in the documentation I read, so the app does not check it. It is sent in the header `X-Subscription-Token`. Docs: <https://api-dashboard.search.brave.com/documentation>. Set a monthly limit there if the dashboard offers one.

Important:

- These must be **API keys from the developer consoles**, not your ChatGPT, Claude or Gemini chat subscription. A chat subscription cannot be used here.
- Treat them like passwords. Do not paste them into chat, issues or commits.
- Set a **spending limit** where the service offers one. OpenRouter lets you cap credits per key.

---

## Step 3: Put the keys in a local `.env` file

1. In a terminal, go to the repo: `cd ~/projects/ez-factcheck`
2. Create your private file from the template: `cp .env.example .env`
3. Open `.env` and fill in the developer-only lines at the bottom. Remove the `#` at the start of each line you fill in:

   ```
   TAVILY_API_KEY=tvly-xxxxxxxxxxxxxxxx
   OPENROUTER_API_KEY=sk-or-xxxxxxxxxxxxxxxx
   # optional second endpoint:
   # GEMINI_API_KEY=AIzaxxxxxxxxxxxxxxxx
   ```

   - No quotes, no spaces around `=`.
   - Leave `HOSTED_MODE=false` as it is.
   - Leave the `HOSTED_*` lines commented out. Those are for running a public instance with your own keys, which is a later step.

4. Check the file is ignored by git: run `git status`. `.env` must **not** appear in the list. (`.gitignore` already excludes it.)
5. Tell me "keys are in `.env`". Do not paste the keys. I will read them from the file.

---

## Step 4: Decide the defaults (I will use these if you say nothing)

These are the open decisions from PLAN.md section 11 that I could not find answered anywhere. Just reply with "ok" to accept all the defaults.

1. **Name:** keep "EZ-Factcheck". Default: keep.
2. **Stack:** Hono + Vite/React, which is already built. Default: keep.
3. **Token budget per check:** default 60,000 tokens (input and output together). Change it if you want to cap cost harder.
4. **Models per role:**
   - Default for OpenRouter (and Gemini, if you add it): a cheap, fast model for `extract`, and a stronger model for `verify` and `judge`.
   - I will pick the current model names from each vendor's docs when I write the presets, and show you the list for approval.

---

## Step 5: Set an eval budget

Running the golden set calls real models and searches. Tell me the maximum you are happy to spend on eval runs for M2. I suggest **5 to 10 USD in total** and will stop and ask before going over. I will also log the cost per run, as PLAN.md requires.

---

## Step 6: Later, not blocking M2

You can ignore these for now. They come with later milestones:

- **Domain name and hosting target** (Cloudflare Workers vs. the ZimaBoard/Proxmox Docker image), plus the **Impressum and privacy policy** details (M5/M6).
- **Brave** account, if you want the second search adapter.

---

## My answers

Fill this in and save the file, or just tell me in chat.

- sources.yaml reviewed: [ ] yes, as edited / [ ] yes, with these changes: ...
- German newspapers (Tier 3): keep / drop / change: ...
- Candidates to enable (dpa-Faktencheck, mimikama, br.de, ministries): ...
- Extra blocklist entries (with a reason for each): ...
- Keys are in `.env`: [ ] Tavily [ ] OpenRouter [ ] Gemini (optional)
- Token budget per check: 60,000 / other: ...
- Eval budget in USD: ...

---

## What I can do without waiting for you

Until your answers come in, I will keep going on the parts that need no keys, such as the prompts, the pipeline wiring against mocked providers, and the SSE route. Anything that needs a real key or your decision stays blocked until you provide it.
