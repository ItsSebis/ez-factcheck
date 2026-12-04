import { describe, expect, it } from "vitest";
import { BraveProvider, buildBraveQuery, plainText } from "./brave.js";
import { jsonResponse, scriptedFetch } from "./testing.js";

const KEY = "BSAsupersecretkey1234567890";
const make = (responses: Parameters<typeof scriptedFetch>[0], cfg = {}) => {
  const s = scriptedFetch(responses);
  return { p: new BraveProvider({ apiKey: KEY, fetch: s.fetch, ...cfg }), ...s };
};
const body = {
  type: "search",
  web: {
    results: [
      {
        url: "https://www.destatis.de/a",
        title: "Arbeitsmarkt &amp; <strong>Quote</strong>",
        description: "Die <strong>Quote</strong> lag bei 5,7 &quot;Prozent&quot;.",
        extra_snippets: ["Zweiter Absatz.", "<b>Dritter</b> Absatz."],
        page_age: "2025-03-01T08:00:00",
      },
      { url: "https://example.org/b", title: null, description: null },
    ],
  },
};

describe("buildBraveQuery", () => {
  it("appends site: terms joined by OR", () => {
    expect(buildBraveQuery("Quote 2023", ["destatis.de", "europa.eu"])).toBe(
      "Quote 2023 site:destatis.de OR site:europa.eu",
    );
  });
  it("removes a site: operator the query itself carries", () => {
    const q = buildBraveQuery("Quote site:evil.example 2023", ["destatis.de"]);
    expect(q).not.toContain("evil.example");
    expect(q).toContain("site:destatis.de");
  });
  it("stays within 600 characters and 75 words, keeping the first (highest priority) domains", () => {
    const domains = Array.from({ length: 300 }, (_, i) => `quelle${i}.example.org`);
    const q = buildBraveQuery("Arbeitslosenquote Deutschland 2023", domains);
    expect(q.length).toBeLessThanOrEqual(600);
    expect(q.split(/\s+/).length).toBeLessThanOrEqual(75);
    expect(q).toContain("site:quelle0.example.org");
    expect(q).not.toContain("site:quelle299.example.org");
  });
  it("skips entries that are not plain host names", () => {
    expect(buildBraveQuery("x", ["a b.de", 'c".de', "ok.de"])).toBe("x site:ok.de");
  });
});

describe("plainText", () => {
  it("drops highlight tags and decodes entities", () => {
    expect(plainText("a <strong>b</strong> &amp; &quot;c&quot;  d")).toBe('a b & "c" d');
  });
});

describe("BraveProvider", () => {
  it("posts the query with site: terms, the token header and plain-text options", async () => {
    const { p, requests } = make([jsonResponse(body)]);
    await p.search("Beschäftigte 2024", {
      allowedDomains: ["destatis.de", "europa.eu"],
      max: 5,
      region: "de",
    });
    const r = requests[0]!;
    expect(r.url).toBe("https://api.search.brave.com/res/v1/web/search");
    expect(r.headers["x-subscription-token"]).toBe(KEY);
    expect(r.body).toMatchObject({
      q: "Beschäftigte 2024 site:destatis.de OR site:europa.eu",
      count: 5,
      text_decorations: false,
      result_filter: "web",
      country: "DE",
      extra_snippets: true,
    });
  });

  it("maps hits: plain-text excerpt from description and extra snippets, page_age as date", async () => {
    const { p } = make([jsonResponse(body)]);
    const res = await p.search("q", { allowedDomains: ["destatis.de"], max: 5 });
    expect(res.credits).toBe(1);
    expect(res.hits[0]).toEqual({
      url: "https://www.destatis.de/a",
      title: "Arbeitsmarkt & Quote",
      snippet: 'Die Quote lag bei 5,7 "Prozent". … Zweiter Absatz. … Dritter Absatz.',
      publishedDate: "2025-03-01",
    });
    expect(res.hits[1]).toEqual({
      url: "https://example.org/b",
      title: "https://example.org/b",
      snippet: "",
    });
  });

  it("returns no hits for a response without web results", async () => {
    const { p } = make([jsonResponse({ type: "search" })]);
    expect((await p.search("q", { allowedDomains: ["a.de"], max: 3 })).hits).toEqual([]);
  });

  it("clamps count to 1..20", async () => {
    const { p, requests } = make([jsonResponse(body), jsonResponse(body)]);
    await p.search("q", { allowedDomains: ["a.de"], max: 99 });
    await p.search("q", { allowedDomains: ["a.de"], max: 0 });
    expect(requests.map((r) => r.body["count"])).toEqual([20, 1]);
  });

  it("retries once without extra snippets when the plan does not include them", async () => {
    const { p, requests } = make([
      jsonResponse({ type: "ErrorResponse", error: { code: "OPTION_NOT_IN_PLAN" } }, 422),
      jsonResponse(body),
    ]);
    const res = await p.search("q", { allowedDomains: ["a.de"], max: 3 });
    expect(requests).toHaveLength(2);
    expect(requests[1]!.body).not.toHaveProperty("extra_snippets");
    expect(res.hits).toHaveLength(2);
  });

  it("discovery searches the open web: no site: terms, no extra snippets", async () => {
    const { p, requests } = make([jsonResponse(body)]);
    await p.search("Verfahren site:x.de", { allowedDomains: [], max: 5, discovery: true });
    expect(requests[0]!.body["q"]).toBe("Verfahren");
    expect(requests[0]!.body).not.toHaveProperty("extra_snippets");
  });

  it("refuses an empty allow-list outside discovery, and an empty key", async () => {
    const { p } = make([]);
    await expect(p.search("q", { allowedDomains: [], max: 3 })).rejects.toThrow(/allowedDomains/);
    expect(() => new BraveProvider({ apiKey: "  " })).toThrow(/No search API key/);
  });

  it.each([
    [422, { error: { code: "SUBSCRIPTION_TOKEN_INVALID" } }, "invalid_key"],
    [404, { error: { code: "SUBSCRIPTION_NOT_FOUND" } }, "invalid_key"],
    [401, {}, "invalid_key"],
    [429, { error: { code: "RATE_LIMITED" } }, "rate_limited"],
    [429, { error: { code: "QUOTA_LIMITED" } }, "quota_exhausted"],
    [402, { error: { code: "CREDIT_EXHAUSTED" } }, "quota_exhausted"],
    [422, { error: { code: "SOMETHING" } }, "bad_request"],
    [500, {}, "server"],
  ])("maps status %i %j to %s", async (status, errBody, kind) => {
    const { p } = make([jsonResponse(errBody, status)]);
    await expect(p.search("q", { allowedDomains: ["a.de"], max: 3 })).rejects.toMatchObject({
      kind,
      provider: "brave",
    });
  });

  it("never puts the key into an error message", async () => {
    const { p } = make([jsonResponse({ error: { code: "X", detail: `bad token ${KEY}` } }, 422)]);
    const e = (await p.search("q", { allowedDomains: ["a.de"], max: 3 }).catch((x) => x)) as Error;
    expect(e.message).not.toContain(KEY);
  });

  it("reads Retry-After on a rate limit", async () => {
    const { p } = make([
      jsonResponse({ error: { code: "RATE_LIMITED" } }, 429, { "retry-after": "2" }),
    ]);
    await expect(p.search("q", { allowedDomains: ["a.de"], max: 3 })).rejects.toMatchObject({
      retryAfterSeconds: 2,
    });
  });

  it("turns a network failure and an unexpected body into provider errors", async () => {
    const a = make([new Error("boom")]);
    await expect(a.p.search("q", { allowedDomains: ["a.de"], max: 3 })).rejects.toMatchObject({
      kind: "network",
    });
    const b = make([jsonResponse({ web: { results: "no" } })]);
    await expect(b.p.search("q", { allowedDomains: ["a.de"], max: 3 })).rejects.toMatchObject({
      kind: "server",
    });
  });
});
