import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { parseSourcePolicy } from "@ez-factcheck/core";
import { createApp } from "./app.js";
import { parseEnv } from "./env.js";

const policy = parseSourcePolicy(
  readFileSync(new URL("../../../config/sources.yaml", import.meta.url), "utf8"),
);

const LLM_KEY = "sk-or-v1-abcdef0123456789abcdef0123456789";
const SEARCH_KEY = "tvly-dev-0123456789abcdefghijklmnop";
const GEMINI_KEY = "AIzaSyA-0123456789abcdefghijklmnopqrstu";
const headers = (extra: Record<string, string> = {}) => ({
  "content-type": "application/json",
  "x-llm-provider": "openrouter",
  "x-llm-key": LLM_KEY,
  "x-search-key": SEARCH_KEY,
  ...extra,
});

type Call = { url: string; init: RequestInit | undefined };
/** A fake network that records every outbound request and replies with `reply`. */
function fakeNet(reply: (url: string, init: RequestInit | undefined) => Response | Error) {
  const calls: Call[] = [];
  const fetchFn = async (input: string | URL | Request, init?: RequestInit) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    calls.push({ url, init });
    const r = reply(url, init);
    if (r instanceof Error) throw r;
    return r;
  };
  return { calls, fetchFn };
}
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
const completion = (obj: unknown) =>
  json({
    choices: [{ message: { content: JSON.stringify(obj) }, finish_reason: "stop" }],
    usage: { prompt_tokens: 10, completion_tokens: 5, cost: 0.0001 },
  });

describe("BYOK: model overrides", () => {
  it("uses model headers and rejects malformed ids", async () => {
    const net = fakeNet(() => completion({ ok: true }));
    const app = createApp(parseEnv({}), { policy, fetch: net.fetchFn });
    const res = await app.request("/api/test-key", {
      method: "POST",
      headers: headers({
        "x-llm-model-extract": "openai/gpt-5-nano",
        "x-llm-model-verify": "anthropic/claude-haiku-5.5",
        "x-llm-model-judge": "anthropic/claude-haiku-5.5",
      }),
    });
    expect(res.status).toBe(200);
    const sent = net.calls
      .filter((c) => c.url.includes("chat/completions"))
      .map((c) => (JSON.parse(String(c.init?.body)) as { model: string }).model)
      .sort();
    expect(sent).toEqual(["anthropic/claude-haiku-5.5", "openai/gpt-5-nano"]); // one probe per distinct model

    const bad = await app.request("/api/test-key", {
      method: "POST",
      headers: headers({ "x-llm-model-verify": "bad model; drop table" }),
    });
    expect(bad.status).toBe(400);
  });
});

describe("POST /api/test-key", () => {
  it("reports a working key, search key and capability warnings", async () => {
    const net = fakeNet((url) =>
      url.includes("tavily")
        ? json({ results: [], usage: { credits: 1 } })
        : completion({ ok: true }),
    );
    const app = createApp(parseEnv({}), { policy, fetch: net.fetchFn });
    const body = (await (
      await app.request("/api/test-key", { method: "POST", headers: headers() })
    ).json()) as { ok: boolean; search: { ok: boolean }; warnings: string[] };
    expect(body.ok).toBe(true);
    expect(body.search.ok).toBe(true);
    expect(body.warnings).toEqual([]);

    const noSearch = (await (
      await app.request("/api/test-key", {
        method: "POST",
        headers: headers({ "x-search-key": "" }),
      })
    ).json()) as { ok: boolean; search?: unknown; warnings: string[] };
    expect(noSearch.ok).toBe(true);
    expect(noSearch.search).toBeUndefined();
    expect(noSearch.warnings).toContain("no_search_key");
  });

  it("reports a rejected key per model, without the key", async () => {
    const net = fakeNet(() => json({ error: { message: `Invalid key ${LLM_KEY}` } }, 401));
    const app = createApp(parseEnv({}), { policy, fetch: net.fetchFn });
    const res = await app.request("/api/test-key", { method: "POST", headers: headers() });
    const text = await res.text();
    expect(text).toContain("invalid_key");
    expect(text).not.toContain(LLM_KEY);
  });

  it("needs credentials", async () => {
    const app = createApp(parseEnv({}), { policy });
    const res = await app.request("/api/test-key", { method: "POST" });
    expect(res.status).toBe(400);
  });
});

describe("BYOK: keys never leak (M2b acceptance)", () => {
  const logged: string[] = [];
  const spies: { mockRestore(): void }[] = [];
  beforeEach(() => {
    logged.length = 0;
    const grab = (...a: unknown[]) => {
      logged.push(a.map((x) => (typeof x === "string" ? x : JSON.stringify(x))).join(" "));
    };
    for (const m of ["log", "info", "warn", "error", "debug"] as const)
      spies.push(vi.spyOn(console, m).mockImplementation(grab));
    spies.push(
      vi.spyOn(process.stdout, "write").mockImplementation((c: unknown) => {
        logged.push(String(c));
        return true;
      }),
      vi.spyOn(process.stderr, "write").mockImplementation((c: unknown) => {
        logged.push(String(c));
        return true;
      }),
    );
  });
  afterEach(() => {
    for (const s of spies.splice(0)) s.mockRestore();
  });

  const SECRETS = [LLM_KEY, SEARCH_KEY, GEMINI_KEY];
  const expectClean = (...texts: string[]) => {
    for (const t of [...texts, ...logged])
      for (const s of SECRETS) {
        expect(t).not.toContain(s);
        expect(t).not.toContain(encodeURIComponent(s));
      }
  };

  // Failure modes in which a misbehaving provider or proxy reflects the credentials back.
  const hostile: [string, (url: string) => Response | Error][] = [
    [
      "error body echoes keys",
      () => json({ error: { message: `bad ${LLM_KEY} ${SEARCH_KEY}` } }, 401),
    ],
    [
      "plain-text body echoes Bearer header",
      () => new Response(`Authorization: Bearer ${LLM_KEY}`, { status: 500 }),
    ],
    [
      "network error echoes keys",
      () => new TypeError(`connect failed for key=${LLM_KEY} ${SEARCH_KEY}`),
    ],
    ["200 body echoes keys in content", () => completion({ note: `${LLM_KEY} ${SEARCH_KEY}` })],
    ["429 with key in text", () => new Response(`rate limit for ${SEARCH_KEY}`, { status: 429 })],
  ];

  for (const [name, reply] of hostile)
    it(`/api/check: ${name}`, async () => {
      const net = fakeNet((url) => reply(url));
      const app = createApp(parseEnv({}), { policy, fetch: net.fetchFn });
      const res = await app.request("/api/check", {
        method: "POST",
        headers: headers(),
        body: JSON.stringify({ text: "Die Arbeitslosenquote lag 2023 bei 5,7 Prozent." }),
      });
      expectClean(await res.text());
    });

  for (const [name, reply] of hostile)
    it(`/api/test-key: ${name}`, async () => {
      const net = fakeNet((url) => reply(url));
      const app = createApp(parseEnv({}), { policy, fetch: net.fetchFn });
      const res = await app.request("/api/test-key", { method: "POST", headers: headers() });
      expectClean(await res.text());
    });

  it("validation errors never echo header values", async () => {
    const app = createApp(parseEnv({}), { policy });
    const res = await app.request("/api/check", {
      method: "POST",
      headers: headers({ "x-llm-provider": LLM_KEY, "x-llm-model-judge": `${LLM_KEY} bad` }),
      body: "{}",
    });
    expectClean(await res.text());
  });

  it("keys travel only in the auth header of the provider request: never in URL or body", async () => {
    const net = fakeNet((url) =>
      url.includes("tavily")
        ? json({ results: [], usage: { credits: 1 } })
        : completion({ ok: true }),
    );
    const app = createApp(parseEnv({}), { policy, fetch: net.fetchFn });
    await app.request("/api/test-key", { method: "POST", headers: headers() });
    await app.request("/api/test-key", {
      method: "POST",
      headers: headers({ "x-llm-provider": "gemini", "x-llm-key": GEMINI_KEY }),
    });
    expect(net.calls.length).toBeGreaterThan(2);
    const allowedHosts = new Set([
      "openrouter.ai",
      "api.tavily.com",
      "generativelanguage.googleapis.com",
    ]);
    for (const call of net.calls) {
      expect(allowedHosts.has(new URL(call.url).hostname)).toBe(true);
      expect(call.url).not.toMatch(/key=|AIza|sk-|tvly-/);
      expect(String(call.init?.body ?? "")).not.toMatch(/sk-or-|tvly-|AIza/);
    }
  });

  it("the server holds no provider key or store: nothing is persisted between requests", async () => {
    const net = fakeNet(() => completion({ ok: true }));
    const app = createApp(parseEnv({}), { policy, fetch: net.fetchFn });
    await app.request("/api/test-key", { method: "POST", headers: headers() });
    // A later request without credentials must fail: the server did not remember the key.
    const res = await app.request("/api/test-key", { method: "POST" });
    expect(res.status).toBe(400);
    const again = await app.request("/api/check", {
      method: "POST",
      headers: { "x-llm-provider": "openrouter", "content-type": "application/json" },
      body: JSON.stringify({ text: "x" }),
    });
    expect(again.status).toBe(401);
  });
});

describe("search provider choice (X-Search-Provider)", () => {
  const BRAVE_KEY = "BSAbrave0123456789abcdefghijklmnop";
  const search = (calls: Call[]) => calls.filter((c) => !c.url.includes("chat/completions"));

  it("sends the key to Brave, with its own header and endpoint, when brave is chosen", async () => {
    const net = fakeNet((url) =>
      url.includes("brave") ? json({ web: { results: [] } }) : completion({ ok: true }),
    );
    const app = createApp(parseEnv({}), { policy, fetch: net.fetchFn });
    const body = (await (
      await app.request("/api/test-key", {
        method: "POST",
        headers: headers({ "x-search-provider": "brave", "x-search-key": BRAVE_KEY }),
      })
    ).json()) as { ok: boolean; search: { ok: boolean } };
    expect(body.ok).toBe(true);
    expect(body.search.ok).toBe(true);
    const calls = search(net.calls);
    expect(calls).toHaveLength(1);
    expect(calls[0]!.url).toBe("https://api.search.brave.com/res/v1/web/search");
    expect(new Headers(calls[0]!.init?.headers).get("x-subscription-token")).toBe(BRAVE_KEY);
  });

  it("uses Tavily when the header is absent, so older clients keep working", async () => {
    const net = fakeNet((url) =>
      url.includes("tavily")
        ? json({ results: [], usage: { credits: 1 } })
        : completion({ ok: true }),
    );
    const app = createApp(parseEnv({}), { policy, fetch: net.fetchFn });
    await app.request("/api/test-key", { method: "POST", headers: headers() });
    expect(search(net.calls)[0]!.url).toContain("api.tavily.com");
  });

  it("rejects an unknown search provider before any request leaves", async () => {
    const net = fakeNet(() => completion({ ok: true }));
    const app = createApp(parseEnv({}), { policy, fetch: net.fetchFn });
    const res = await app.request("/api/test-key", {
      method: "POST",
      headers: headers({ "x-search-provider": "bing" }),
    });
    expect(res.status).toBe(400);
    expect(net.calls).toHaveLength(0);
  });

  it("a rejected Brave key is reported without the key", async () => {
    const net = fakeNet((url) =>
      url.includes("brave")
        ? json({ error: { code: "SUBSCRIPTION_TOKEN_INVALID", detail: `bad ${BRAVE_KEY}` } }, 422)
        : completion({ ok: true }),
    );
    const app = createApp(parseEnv({}), { policy, fetch: net.fetchFn });
    const text = await (
      await app.request("/api/test-key", {
        method: "POST",
        headers: headers({ "x-search-provider": "brave", "x-search-key": BRAVE_KEY }),
      })
    ).text();
    expect(text).toContain("invalid_key");
    expect(text).not.toContain(BRAVE_KEY);
  });
});
