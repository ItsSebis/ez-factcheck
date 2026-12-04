import { describe, expect, it } from "vitest";
import { SearxngProvider, buildSearxngQuery, parseInstanceUrl } from "./searxng.js";
import { jsonResponse, scriptedFetch } from "./testing.js";

const BASE = "https://search.example.org";
const KEY = "proxy-token-0123456789";
const make = (responses: Parameters<typeof scriptedFetch>[0], cfg: object = {}) => {
  const s = scriptedFetch(responses);
  return { p: new SearxngProvider({ baseUrl: BASE, fetch: s.fetch, ...cfg }), ...s };
};
const opts = { allowedDomains: ["destatis.de", "europa.eu"], max: 5 };
const body = {
  query: "q",
  results: [
    {
      url: "https://www.destatis.de/a",
      title: "Arbeitsmarkt <b>Quote</b>",
      content: "Die <em>Quote</em>  lag bei 5,7 Prozent.",
      publishedDate: "2025-03-01T00:00:00",
      engine: "google",
    },
    { url: "https://www.destatis.de/a", title: "duplicate", content: "x" },
    { url: "javascript:alert(1)", title: "bad", content: "x" },
    { url: "https://example.org/b", title: null, content: null },
  ],
  unresponsive_engines: [],
};

describe("parseInstanceUrl", () => {
  it("accepts a public https address, with a path prefix, and trims the slash", () => {
    expect(parseInstanceUrl(" https://search.example.org/ ", false)).toEqual({
      ok: true,
      base: "https://search.example.org",
    });
    expect(parseInstanceUrl("https://example.org/searx/", false)).toEqual({
      ok: true,
      base: "https://example.org/searx",
    });
    expect(parseInstanceUrl("https://search.example.org:8443", false).ok).toBe(true);
  });
  it("without the private opt-in: refuses private networks, localhost, http on the internet, odd ports", () => {
    for (const u of [
      "http://127.0.0.1:8080",
      "http://localhost:8080",
      "https://192.168.1.10",
      "https://[::1]",
      "https://10.0.0.5",
      "http://search.example.org",
      "https://search.example.org:6379",
      "https://metadata.internal",
      "ftp://search.example.org",
      "https://user:pw@search.example.org",
      "not a url",
      "",
      "https://search.example.org/?x=1",
      "https://search.example.org/#x",
    ])
      expect(parseInstanceUrl(u, false).ok, u).toBe(false);
  });
  it("a private address on an odd port is called private, not 'port not allowed'", () => {
    const r = parseInstanceUrl("http://127.0.0.1:8085", false);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.message).toContain("SEARXNG_ALLOW_PRIVATE");
    const odd = parseInstanceUrl("https://search.example.org:6379", false);
    if (!odd.ok) expect(odd.message).toContain("port");
  });
  it("with the private opt-in: allows LAN, localhost, http and any port, but still no credentials or query", () => {
    expect(parseInstanceUrl("http://192.168.1.10:8888", true)).toEqual({
      ok: true,
      base: "http://192.168.1.10:8888",
    });
    expect(parseInstanceUrl("http://localhost:8080/", true).ok).toBe(true);
    expect(parseInstanceUrl("http://user:pw@localhost:8080", true).ok).toBe(false);
    expect(parseInstanceUrl("ftp://localhost", true).ok).toBe(false);
    expect(parseInstanceUrl("http://localhost:8080/?q=1", true).ok).toBe(false);
  });
});

describe("buildSearxngQuery", () => {
  it("groups the first domains as (site:a OR site:b)", () => {
    expect(buildSearxngQuery("Quote 2023", ["destatis.de", "europa.eu"])).toBe(
      "Quote 2023 (site:destatis.de OR site:europa.eu)",
    );
  });
  it("uses at most 8 domains, stays under 300 characters, and drops a site: the query itself carries", () => {
    const many = Array.from({ length: 50 }, (_, i) => `quelle${i}.example.org`);
    const q = buildSearxngQuery("Arbeitslosenquote site:evil.example", many);
    expect(q).not.toContain("evil.example");
    expect(q.match(/site:/g)).toHaveLength(8);
    expect(q.length).toBeLessThanOrEqual(300);
    const long = buildSearxngQuery("w ".repeat(120).trim(), many);
    expect(long.length).toBeLessThanOrEqual(300);
  });
  it("skips entries that are not plain host names", () => {
    expect(buildSearxngQuery("x", ["a b.de", 'c".de', "ok.de"])).toBe("x (site:ok.de)");
  });
});

describe("SearxngProvider", () => {
  it("rejects a bad address when constructed, with the reason", () => {
    expect(() => new SearxngProvider({ baseUrl: "http://192.168.1.2" })).toThrow(
      /public SearXNG addresses/,
    );
    expect(
      () => new SearxngProvider({ baseUrl: "http://192.168.1.2", allowPrivate: true }),
    ).not.toThrow();
  });

  it("GETs /search with format=json and the site: terms; no key header without a key", async () => {
    const { p, requests } = make([jsonResponse(body)]);
    await p.search("Beschäftigte 2024", opts);
    const r = requests[0]!;
    const url = new URL(r.url);
    expect(url.origin + url.pathname).toBe("https://search.example.org/search");
    expect(url.searchParams.get("format")).toBe("json");
    expect(url.searchParams.get("q")).toBe(
      "Beschäftigte 2024 (site:destatis.de OR site:europa.eu)",
    );
    expect(r.headers["authorization"]).toBeUndefined();
  });

  it("sends the optional key as a Bearer token", async () => {
    const { p, requests } = make([jsonResponse(body)], { apiKey: KEY });
    await p.search("q", opts);
    expect(requests[0]!.headers["authorization"]).toBe(`Bearer ${KEY}`);
  });

  it("keeps a path prefix of the instance", async () => {
    const { p, requests } = make([jsonResponse(body)], { baseUrl: "https://example.org/searx/" });
    await p.search("q", opts);
    expect(new URL(requests[0]!.url).pathname).toBe("/searx/search");
  });

  it("maps hits: plain text, only http(s), no duplicates, date, and costs nothing", async () => {
    const { p } = make([jsonResponse(body)]);
    const res = await p.search("q", opts);
    expect(res.credits).toBe(0);
    expect(res.degraded).toBeUndefined();
    expect(res.hits).toEqual([
      {
        url: "https://www.destatis.de/a",
        title: "Arbeitsmarkt Quote",
        snippet: "Die Quote lag bei 5,7 Prozent.",
        publishedDate: "2025-03-01",
      },
      { url: "https://example.org/b", title: "https://example.org/b", snippet: "" },
    ]);
  });

  it("limits the number of hits to max", async () => {
    const many = {
      results: Array.from({ length: 30 }, (_, i) => ({ url: `https://a.de/${i}`, content: "x" })),
    };
    const { p } = make([jsonResponse(many)]);
    expect((await p.search("q", { ...opts, max: 3 })).hits).toHaveLength(3);
  });

  it("reports engines that did not answer as degraded, when there are still hits", async () => {
    const { p } = make([
      jsonResponse({
        ...body,
        unresponsive_engines: [["google", "CAPTCHA"], ["bing", "timeout"], "brave"],
      }),
    ]);
    const res = await p.search("q", opts);
    expect(res.hits.length).toBeGreaterThan(0);
    expect(res.degraded).toEqual(["google (CAPTCHA)", "bing (timeout)", "brave"]);
  });

  it("no hits and engines down is an error (not 'nothing exists'), naming the engines", async () => {
    const { p } = make([
      jsonResponse({
        results: [],
        unresponsive_engines: [["google", "Suspended: too many requests"]],
      }),
    ]);
    await expect(p.search("q", opts)).rejects.toMatchObject({
      kind: "rate_limited",
      provider: "searxng",
      message: expect.stringContaining("google (Suspended: too many requests)"),
    });
  });

  it("no hits and no failed engines is just an empty answer", async () => {
    const { p } = make([jsonResponse({ results: [], unresponsive_engines: [] })]);
    expect((await p.search("q", opts)).hits).toEqual([]);
  });

  it("discovery searches without site: terms", async () => {
    const { p, requests } = make([jsonResponse(body)]);
    await p.search("Verfahren site:x.de", { allowedDomains: [], max: 5, discovery: true });
    expect(new URL(requests[0]!.url).searchParams.get("q")).toBe("Verfahren");
  });

  it("refuses an empty allow-list outside discovery", async () => {
    const { p } = make([]);
    await expect(p.search("q", { allowedDomains: [], max: 3 })).rejects.toThrow(/allowedDomains/);
  });

  it.each([
    [401, "invalid_key", /did not accept the one given/],
    [403, "bad_request", /json is not enabled/],
    [404, "bad_request", /does not look like a SearXNG/],
    [429, "rate_limited", /rate-limiting/],
    [418, "bad_request", /HTTP 418|teapot/],
    [502, "server", /./],
  ])("maps status %i to %s with a useful message", async (status, kind, msg) => {
    const { p } = make([new Response("teapot", { status })]);
    await expect(p.search("q", opts)).rejects.toMatchObject({
      kind,
      provider: "searxng",
      message: expect.stringMatching(msg),
    });
  });

  it("an HTML page instead of JSON says to check the address and json", async () => {
    const { p } = make([
      new Response("<html>hi</html>", { headers: { "content-type": "text/html" } }),
    ]);
    await expect(p.search("q", opts)).rejects.toMatchObject({
      kind: "server",
      message: expect.stringMatching(/json is enabled/),
    });
  });

  it("never puts the key or the instance address into an error message", async () => {
    const { p } = make([new Response(`failed for ${BASE} with ${KEY}`, { status: 500 })], {
      apiKey: KEY,
    });
    const e = (await p.search("q", opts).catch((x) => x)) as Error;
    expect(e.message).not.toContain(KEY);
    expect(e.message).not.toContain(BASE);
  });

  it("reads Retry-After on a rate limit, and turns a network failure into a provider error", async () => {
    const a = make([new Response("slow down", { status: 429, headers: { "retry-after": "3" } })]);
    await expect(a.p.search("q", opts)).rejects.toMatchObject({ retryAfterSeconds: 3 });
    const b = make([new Error("ECONNREFUSED")]);
    await expect(b.p.search("q", opts)).rejects.toMatchObject({ kind: "network" });
  });
});
