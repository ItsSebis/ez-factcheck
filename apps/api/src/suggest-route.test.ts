import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { MemoryStore, parseSourcePolicy, type SafeFetchLike } from "@ez-factcheck/core";
import { createApp } from "./app.js";
import { parseEnv } from "./env.js";
import { createLogger } from "./request-log.js";

const policy = parseSourcePolicy(
  readFileSync(new URL("../../../config/sources.yaml", import.meta.url), "utf8"),
);
const TOKEN = "admin-token-0123456789abcdef";
const LLM_KEY = "sk-or-v1-abcdef0123456789abcdef0123456789";
const SEARCH_KEY = "tvly-dev-0123456789abcdefghijklmnop";
const SECRET_CLAIM = "Die Arbeitslosenquote lag 2023 bei 5,7 Prozent.";
const TEXT = `${SECRET_CLAIM} Das ist eine Katastrophe für unser Land.`;

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
const completion = (obj: unknown) =>
  json({
    choices: [{ message: { content: JSON.stringify(obj) }, finish_reason: "stop" }],
    usage: { prompt_tokens: 10, completion_tokens: 5 },
  });

const ABOUT =
  "Über uns. Die Beispiel-Nachrichten GmbH gehört zu 100 Prozent der Stiftung Beispiel. Korrekturen werden unter jedem Artikel veröffentlicht und geprüft.";

/** Fake network: model answers by schema name; the search returns an unlisted blog only when asked without a domain filter. */
function fakeNet(opts: { blogTitle?: string } = {}) {
  const tavily: { includeDomains: boolean; query: string }[] = [];
  const answers: Record<string, unknown> = {
    segment: {
      language: "de",
      statements: [
        {
          quote: SECRET_CLAIM,
          type: "fact_claim",
          claim: "Die Arbeitslosenquote in Deutschland lag 2023 bei 5,7 Prozent.",
          checkable: true,
          ref_period: "2023",
          search_query: "Arbeitslosenquote Deutschland 2023",
          opinion_kind: null,
          rationale: "Zahl",
        },
      ],
    },
    query: { query: "Erwerbslosenquote 2023 Statistik" },
    neutrality: { phrases: [], score: 60 },
    opinions: { opinions: [] },
    assess: {
      neutrality: "News and commentary are labelled.",
      track_record: "Corrections are published.",
      transparency: "Owned by a foundation.",
      nature: "secondary",
      evidence: [
        {
          about: "transparency",
          quote: "gehört zu 100 Prozent der Stiftung Beispiel",
          url: "https://news.example/a",
        },
        {
          about: "track_record",
          quote: "Korrekturen werden unter jedem Artikel veröffentlicht",
          url: "https://news.example/a",
        },
      ],
      proposed_tier: "2",
      proposed_region: "de",
      summary: "A news outlet owned by a foundation.",
    },
  };
  const fetchFn = async (input: string | URL | Request, init?: RequestInit) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    const body = JSON.parse(String(init?.body ?? "{}")) as {
      query?: string;
      include_domains?: string[];
      response_format?: { json_schema?: { name?: string } };
    };
    if (url.includes("tavily")) {
      tavily.push({ includeDomains: Array.isArray(body.include_domains), query: body.query ?? "" });
      return json({
        results: body.include_domains
          ? []
          : [
              {
                url: "https://news.example/a?session=SECRET",
                title: opts.blogTitle ?? "Beispiel-Nachrichten",
                content: "x",
              },
            ],
        usage: { credits: 1 },
      });
    }
    const name = body.response_format?.json_schema?.name ?? "";
    return completion(answers[name] ?? { ok: true });
  };
  const safeFetch: SafeFetchLike = async () =>
    new Response(`<html><body><p>${ABOUT}</p></body></html>`, {
      headers: { "content-type": "text/html" },
    });
  return { fetchFn, safeFetch, tavily };
}

const creds = {
  "x-llm-provider": "openrouter",
  "x-llm-key": LLM_KEY,
  "x-search-key": SEARCH_KEY,
};
const admin = { authorization: `Bearer ${TOKEN}` };

function make(env: Record<string, string> = {}, net = fakeNet(), logs: string[] = []) {
  const app = createApp(
    parseEnv({ RATE_LIMIT_PER_MIN: "0", SUGGEST_SOURCES: "true", ADMIN_TOKEN: TOKEN, ...env }),
    {
      policy,
      fetch: net.fetchFn,
      safeFetch: net.safeFetch,
      suggestStore: new MemoryStore(),
      logger: createLogger((l) => logs.push(l)),
    },
  );
  return { app, net, logs };
}

async function check(app: ReturnType<typeof make>["app"]) {
  const res = await app.request("/api/check", {
    method: "POST",
    headers: { "content-type": "application/json", ...creds },
    body: JSON.stringify({ text: TEXT }),
  });
  const text = await res.text(); // read to the end so the stream finishes
  const events = text
    .split("\n")
    .filter((l) => l.startsWith("data:"))
    .map(
      (l) =>
        JSON.parse(l.slice(5)) as {
          type: string;
          result?: { claims: { verdict: string; sources: unknown[] }[] };
        },
    );
  return events;
}
const list = async (app: ReturnType<typeof make>["app"]) =>
  (await (await app.request("/api/admin/suggestions", { headers: admin })).json()) as {
    suggestions: {
      host: string;
      hits: number;
      status: string;
      exampleUrl: string;
      assessment?: { proposedTier: string; evidence: unknown[] };
    }[];
  };

describe("collecting suggestions (M5b acceptance)", () => {
  it("a run with an unlisted domain makes a queue entry; the claim stays unverifiable; no input text is stored", async () => {
    const { app } = make();
    const events = await check(app);
    const result = events.find((e) => e.type === "result");
    expect(result?.result?.claims[0]).toMatchObject({ verdict: "unverifiable", sources: [] });

    // Let the fire-and-forget recording finish.
    await new Promise((r) => setTimeout(r, 20));
    const { suggestions } = await list(app);
    expect(suggestions).toHaveLength(1);
    expect(suggestions[0]).toMatchObject({ host: "news.example", hits: 1, status: "pending" });
    expect(suggestions[0]!.exampleUrl).toBe("https://news.example/a"); // query string stripped

    const stored = JSON.stringify(suggestions);
    expect(stored).not.toContain("Arbeitslosenquote");
    expect(stored).not.toContain("Katastrophe");
    expect(stored).not.toContain("SECRET");
    expect(stored).not.toContain(LLM_KEY);
    expect(stored).not.toContain(SEARCH_KEY);
  });

  it("counts one per check, not per mention", async () => {
    const { app } = make();
    await check(app);
    await check(app);
    await new Promise((r) => setTimeout(r, 20));
    expect((await list(app)).suggestions[0]!.hits).toBe(2);
  });

  it("does nothing when SUGGEST_SOURCES is off: no open-web search", async () => {
    const { app, net } = make({ SUGGEST_SOURCES: "false" });
    await check(app);
    expect(net.tavily.every((t) => t.includeDomains)).toBe(true);
    const res = await app.request("/api/admin/suggestions", { headers: admin });
    expect(res.status).toBe(409);
  });

  it("with it on, the open-web search happens once per check and is the only one without a domain filter", async () => {
    const { app, net } = make();
    await check(app);
    expect(net.tavily.filter((t) => !t.includeDomains)).toHaveLength(1);
  });

  it("stores a hostile title as inert text", async () => {
    const { app } = make({}, fakeNet({ blogTitle: "<script>alert(1)</script>\u0000\nBlog" }));
    await check(app);
    await new Promise((r) => setTimeout(r, 20));
    const [s] = (await list(app)).suggestions;
    const raw = await (await app.request("/api/admin/suggestions", { headers: admin })).text();
    expect(raw).not.toContain("\\u0000");
    expect(s).toBeDefined();
  });
});

describe("admin access", () => {
  it("does not exist without ADMIN_TOKEN: 404 like any unknown route", async () => {
    const { app } = make({ ADMIN_TOKEN: "" });
    for (const [method, path] of [
      ["GET", "/api/admin/suggestions"],
      ["POST", "/api/admin/suggestions/news.example/accept"],
      ["POST", "/api/admin/anything"],
    ] as const) {
      const res = await app.request(path, { method, headers: admin });
      expect(res.status).toBe(404);
    }
  });
  it("401 without the token or with a wrong one", async () => {
    const { app } = make();
    expect((await app.request("/api/admin/suggestions")).status).toBe(401);
    expect(
      (await app.request("/api/admin/suggestions", { headers: { authorization: "Bearer nope" } }))
        .status,
    ).toBe(401);
    expect(
      (await app.request("/api/admin/suggestions", { headers: { authorization: TOKEN } })).status,
    ).toBe(401);
    expect((await app.request("/api/admin/suggestions", { headers: admin })).status).toBe(200);
  });
  it("rate-limits guessing", async () => {
    const { app } = make();
    const codes: number[] = [];
    for (let i = 0; i < 14; i++)
      codes.push(
        (
          await app.request("/api/admin/suggestions", {
            headers: { authorization: `Bearer g${i}` },
          })
        ).status,
      );
    expect(codes).toContain(429);
  });
  it("refuses a short token at startup", () => {
    expect(() => parseEnv({ ADMIN_TOKEN: "short" })).toThrow(/at least 16/);
  });
});

describe("assess, accept, reject, block", () => {
  async function seeded() {
    const m = make();
    await check(m.app);
    await new Promise((r) => setTimeout(r, 20));
    return m;
  }
  const post = (app: ReturnType<typeof make>["app"], path: string, body?: unknown, extra = {}) =>
    app.request(`/api/admin/suggestions/${path}`, {
      method: "POST",
      headers: { "content-type": "application/json", ...admin, ...extra },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });

  it("assesses with the reviewer's key, keeps verified quotes, and only once per period", async () => {
    const { app, net } = await seeded();
    expect((await post(app, "news.example/assess")).status).toBe(400); // no key headers
    const res = await post(app, "news.example/assess", undefined, creds);
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      cached: boolean;
      suggestion: { assessment: { proposedTier: string; evidence: unknown[]; pagesRead: number } };
    };
    expect(body.cached).toBe(false);
    expect(body.suggestion.assessment).toMatchObject({ proposedTier: "2" });
    expect(body.suggestion.assessment.evidence).toHaveLength(2);
    expect(body.suggestion.assessment.pagesRead).toBeGreaterThan(0);
    const again = (await (await post(app, "news.example/assess", undefined, creds)).json()) as {
      cached: boolean;
    };
    expect(again.cached).toBe(true);
    expect(net.tavily.length).toBeGreaterThan(0);
  });

  it("accept returns a draft entry that parseSourcePolicy accepts, and leaves the queue", async () => {
    const { app } = await seeded();
    const res = await post(app, "news.example/accept", {
      tier: 2,
      region: "de",
      rationale: "Established news outlet with a published corrections policy.",
      evidence: "https://news.example/standards",
    });
    expect(res.status).toBe(200);
    const { yaml, section } = (await res.json()) as { yaml: string; section: string };
    expect(section).toBe("sources");
    const base = readFileSync(new URL("../../../config/sources.yaml", import.meta.url), "utf8");
    const merged = parseSourcePolicy(
      base.replace(
        /\nsources:\n/,
        `\nsources:\n${yaml
          .split("\n")
          .filter(Boolean)
          .map((l) => `  ${l}`)
          .join("\n")}\n`,
      ),
    );
    expect(merged.sources.some((s) => s.domain === "news.example" && s.tier === 2)).toBe(true);
    expect((await list(app)).suggestions[0]!.status).toBe("accepted");
    // Nothing was written: the running policy is unchanged.
    expect(policy.sources.some((s) => s.domain === "news.example")).toBe(false);
  });

  it("refuses an invalid draft and a domain that is not the host or its parent", async () => {
    const { app } = await seeded();
    const ok = {
      tier: 2,
      region: "de",
      rationale: "Established news outlet with a published corrections policy.",
      evidence: "https://news.example/standards",
    };
    expect((await post(app, "news.example/accept", { ...ok, tier: 9 })).status).toBe(422);
    expect(
      (await post(app, "news.example/accept", { ...ok, evidence: "javascript:alert(1)" })).status,
    ).toBe(422);
    expect((await post(app, "news.example/accept", { ...ok, domain: "destatis.de" })).status).toBe(
      400,
    );
    expect((await post(app, "news.example/accept", { tier: 2 })).status).toBe(400);
    expect((await list(app)).suggestions[0]!.status).toBe("pending");
  });

  it("reject is remembered: the domain is not suggested again", async () => {
    const { app } = await seeded();
    expect((await post(app, "news.example/reject")).status).toBe(200);
    await check(app);
    await new Promise((r) => setTimeout(r, 20));
    const [s] = (await list(app)).suggestions;
    expect(s).toMatchObject({ status: "rejected", hits: 1 });
  });

  it("block returns a blocklist draft", async () => {
    const { app } = await seeded();
    const res = await post(app, "news.example/block", {
      rationale: "Publishes fabricated stories.",
      evidence: "https://example.org/report",
    });
    expect(res.status).toBe(200);
    expect(((await res.json()) as { section: string }).section).toBe("blocklist");
    expect((await list(app)).suggestions[0]!.status).toBe("blocked");
  });

  it("unknown or malformed hosts are 404", async () => {
    const { app } = await seeded();
    for (const h of ["other.example", "..%2Fetc", "UPPER", "x"])
      expect((await post(app, `${h}/reject`)).status).toBe(404);
  });

  it("logs no domain, text or key", async () => {
    const logs: string[] = [];
    const m = make({}, fakeNet(), logs);
    await check(m.app);
    await new Promise((r) => setTimeout(r, 20));
    await post(m.app, "news.example/assess", undefined, creds);
    const log = logs.join("\n");
    for (const s of ["news.example", "Arbeitslosenquote", LLM_KEY, SEARCH_KEY, TOKEN])
      expect(log).not.toContain(s);
  });
});
