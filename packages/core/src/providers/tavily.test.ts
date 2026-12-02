import { describe, expect, it } from "vitest";
import { TavilyProvider, normalizePublishedDate } from "./tavily.js";
import { jsonResponse, scriptedFetch } from "./testing.js";

const KEY = "tvly-dev-supersecretkey1234567";
const make = (responses: Parameters<typeof scriptedFetch>[0], cfg = {}) => {
  const s = scriptedFetch(responses);
  return { p: new TavilyProvider({ apiKey: KEY, fetch: s.fetch, ...cfg }), ...s };
};
const body = {
  query: "q",
  results: [
    {
      url: "https://www.destatis.de/a",
      title: "A",
      content: "snippet a",
      raw_content: "full text a",
      published_date: "Sat, 01 Mar 2025 00:00:00 GMT",
      score: 0.9,
    },
    {
      url: "https://example.org/b",
      title: null,
      content: "snippet b",
      raw_content: null,
      published_date: null,
      score: 0.5,
    },
  ],
  response_time: 0.4,
  usage: { credits: 1 },
};

describe("TavilyProvider", () => {
  it("sends the allow-list as include_domains, with auth and raw content", async () => {
    const { p, requests } = make([jsonResponse(body)]);
    await p.search("Beschäftigte 2024", {
      allowedDomains: ["destatis.de", "europa.eu"],
      max: 5,
      region: "de",
    });
    const r = requests[0]!;
    expect(r.url).toBe("https://api.tavily.com/search");
    expect(r.headers.authorization).toBe(`Bearer ${KEY}`);
    expect(r.body).toMatchObject({
      query: "Beschäftigte 2024",
      search_depth: "basic",
      max_results: 5,
      include_domains: ["destatis.de", "europa.eu"],
      include_raw_content: "text",
      include_usage: true,
    });
  });
  it("maps results, keeping raw content as `content` and snippet separately", async () => {
    const { p } = make([jsonResponse(body)]);
    const res = await p.search("q", { allowedDomains: ["destatis.de"], max: 5 });
    expect(res.credits).toBe(1);
    expect(res.hits[0]).toEqual({
      url: "https://www.destatis.de/a",
      title: "A",
      snippet: "snippet a",
      publishedDate: "2025-03-01",
      content: "full text a",
    });
    expect(res.hits[1]).toEqual({
      url: "https://example.org/b",
      title: "https://example.org/b",
      snippet: "snippet b",
    });
  });
  it("clamps max_results to 1..20, caps include_domains at 300, and prices advanced at 2 credits", async () => {
    const many = Array.from({ length: 400 }, (_, i) => `d${i}.example`);
    const { p, requests } = make([jsonResponse({ results: [] })], {
      searchDepth: "advanced",
      includeRawContent: false,
    });
    const res = await p.search("q", { allowedDomains: many, max: 99 });
    expect(requests[0]!.body.max_results).toBe(20);
    expect((requests[0]!.body.include_domains as string[]).length).toBe(300);
    expect((requests[0]!.body.include_domains as string[])[0]).toBe("d0.example");
    expect(requests[0]!.body.include_raw_content).toBe(false);
    expect(res.credits).toBe(2);
  });
  it("does not send a country filter (it returned zero results together with include_domains)", async () => {
    const { p, requests } = make([jsonResponse({ results: [] })]);
    await p.search("q", { allowedDomains: ["destatis.de"], max: 3, region: "de" });
    expect(requests[0]!.body).not.toHaveProperty("country");
  });
  it("caps raw content so huge pages cannot exhaust memory", async () => {
    const huge = "x".repeat(500_000);
    const { p } = make(
      [
        jsonResponse({
          results: [{ url: "https://destatis.de/a", content: "s", raw_content: huge }],
        }),
      ],
      {
        maxContentChars: 1000,
      },
    );
    const res = await p.search("q", { allowedDomains: ["destatis.de"], max: 3 });
    expect(res.hits[0]!.content).toHaveLength(1000);
  });
  it("normalizes publication dates and drops unparseable ones", async () => {
    expect(normalizePublishedDate("Sun, 31 Dec 2023 00:00:00 GMT")).toBe("2023-12-31");
    expect(normalizePublishedDate("not a date")).toBeUndefined();
  });
  it("refuses to search without an allow-list", async () => {
    const { p, requests } = make([]);
    await expect(p.search("q", { allowedDomains: [], max: 3 })).rejects.toThrow(/allowedDomains/);
    expect(requests).toHaveLength(0);
  });
  it.each([
    [401, { detail: { error: "Unauthorized: missing or invalid API key." } }, "invalid_key"],
    [
      429,
      { detail: { error: "Your request has been blocked due to excessive requests." } },
      "rate_limited",
    ],
    [
      432,
      { detail: { error: "This request exceeds your plan's set usage limit." } },
      "quota_exhausted",
    ],
    [
      433,
      { detail: { error: "This request exceeds the pay-as-you-go limit." } },
      "quota_exhausted",
    ],
    [400, { detail: { error: "Invalid topic." } }, "bad_request"],
    [422, { detail: [{ type: "x", loc: ["body"], msg: "bad" }] }, "bad_request"],
    [500, { detail: { error: "Internal Server Error" } }, "server"],
  ])("HTTP %i maps to %s", async (status, errBody, kind) => {
    const { p } = make([
      jsonResponse(errBody, status, status === 429 ? { "retry-after": "3" } : {}),
    ]);
    const err = await p
      .search("q", { allowedDomains: ["a.example"], max: 3 })
      .catch((e: unknown) => e);
    expect(err).toMatchObject({ kind, status });
    if (status === 429) expect(err).toMatchObject({ retryAfterSeconds: 3 });
  });
  it("redacts an echoed key", async () => {
    const { p } = make([jsonResponse({ detail: { error: `bad key ${KEY}` } }, 401)]);
    const err = (await p
      .search("q", { allowedDomains: ["a.example"], max: 3 })
      .catch((e: unknown) => e)) as Error;
    expect(err.message).not.toContain("supersecret");
  });
});
