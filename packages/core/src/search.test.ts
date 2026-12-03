import { describe, expect, it } from "vitest";
import sourcesYaml from "../../../config/sources.yaml?raw";
import { RunBudget } from "./providers/budget.js";
import type { SearchHit, SearchProvider } from "./providers/types.js";
import { discoverUnlisted, filterHits, searchForClaim } from "./search.js";
import { parseSourcePolicy } from "./sources.js";

const policy = parseSourcePolicy(sourcesYaml);
const hit = (url: string, extra: Partial<SearchHit> = {}): SearchHit => ({
  url,
  title: url,
  snippet: "s",
  ...extra,
});

function fakeSearch(
  ...pages: SearchHit[][]
): SearchProvider & { calls: { query: string; domains: readonly string[] }[] } {
  const calls: { query: string; domains: readonly string[] }[] = [];
  let i = 0;
  return {
    id: "fake",
    calls,
    async search(query, opts) {
      calls.push({ query, domains: opts.allowedDomains });
      return { hits: pages[i++] ?? [], credits: 1 };
    },
  };
}
const budget = (maxSearches = 25) => new RunBudget({ maxTokens: 1000, maxSearches });

describe("filterHits", () => {
  it("separates allowed, unlisted and blocked hits and dedupes", () => {
    const f = filterHits(policy, [
      hit("https://www.destatis.de/x"),
      hit("https://www.destatis.de/x"),
      hit("https://de.rt.com/y"),
      hit("https://random-blog.example/a"),
      hit("https://random-blog.example/b"),
      hit("https://www.news.example/c"),
      hit("javascript:alert(1)"),
      hit("not a url"),
    ]);
    expect(f.allowed.map((h) => h.url)).toEqual(["https://www.destatis.de/x"]);
    expect(f.allowed[0]!.entry.tier).toBe(1);
    expect(f.blocked).toBe(1);
    expect(f.unlisted.map((u) => u.host)).toEqual(["random-blog.example", "news.example"]);
  });
  it("applies path rules the search backend cannot (Tier 3 vs Tier 2 on tagesschau.de)", () => {
    const f = filterHits(policy, [
      hit("https://www.tagesschau.de/faktenfinder/a"),
      hit("https://www.tagesschau.de/inland/b"),
    ]);
    expect(f.allowed.map((h) => h.entry.tier)).toEqual([2, 3]);
  });
  it("unlisted entries carry only host, url and title", () => {
    const f = filterHits(policy, [
      hit("https://x.example/p", { snippet: "contains the user's claim text" }),
    ]);
    expect(Object.keys(f.unlisted[0]!).sort()).toEqual(["host", "title", "url"]);
  });
});

describe("searchForClaim", () => {
  it("uses one search when the first has an allow-listed hit", async () => {
    const s = fakeSearch([hit("https://www.destatis.de/x")]);
    const r = await searchForClaim({
      provider: s,
      policy,
      budget: budget(),
      query: "q1",
      reformulate: () => "q2",
    });
    expect(r.searches).toBe(1);
    expect(s.calls).toHaveLength(1);
    expect(r.hits).toHaveLength(1);
  });
  it("passes the DE/EU-first allow-list to the backend", async () => {
    const s = fakeSearch([hit("https://www.destatis.de/x")]);
    await searchForClaim({ provider: s, policy, budget: budget(), query: "q" });
    const d = s.calls[0]!.domains;
    expect(d.indexOf("destatis.de")).toBeLessThan(d.indexOf("who.int"));
  });
  it("searches only decisive tiers and treats Tier-3 hits as no hit", async () => {
    const s = fakeSearch(
      [hit("https://www.spiegel.de/a"), hit("https://www.tagesschau.de/inland/b")],
      [hit("https://www.destatis.de/c")],
    );
    const r = await searchForClaim({
      provider: s,
      policy,
      budget: budget(),
      query: "q1",
      reformulate: () => "q2",
    });
    expect(s.calls[0]!.domains).not.toContain("spiegel.de");
    expect(s.calls[0]!.domains).not.toContain("wikipedia.org");
    expect(s.calls[0]!.domains).toContain("destatis.de");
    expect(r.searches).toBe(2);
    expect(r.hits.map((h) => h.host)).toEqual(["destatis.de"]);
  });
  it("can include Tier 3 when asked to", async () => {
    const s = fakeSearch([hit("https://www.spiegel.de/a")]);
    const r = await searchForClaim({
      provider: s,
      policy,
      budget: budget(),
      query: "q1",
      maxTier: 3,
    });
    expect(s.calls[0]!.domains).toContain("spiegel.de");
    expect(r.hits).toHaveLength(1);
  });
  it("reformulates once when the first search yields no listed hit, and keeps unlisted hits from both", async () => {
    const s = fakeSearch(
      [hit("https://blog-a.example/1")],
      [hit("https://blog-b.example/2"), hit("https://www.rki.de/z")],
    );
    const r = await searchForClaim({
      provider: s,
      policy,
      budget: budget(),
      query: "q1",
      reformulate: () => "q2",
    });
    expect(s.calls.map((c) => c.query)).toEqual(["q1", "q2"]);
    expect(r.searches).toBe(2);
    expect(r.hits.map((h) => h.host)).toEqual(["rki.de"]);
    expect(r.unlisted.map((u) => u.host)).toEqual(["blog-a.example", "blog-b.example"]);
  });
  it("never searches a third time, and skips an identical reformulation", async () => {
    const s = fakeSearch([], [], []);
    await searchForClaim({
      provider: s,
      policy,
      budget: budget(),
      query: "q1",
      reformulate: () => "q2",
    });
    expect(s.calls).toHaveLength(2);
    const s2 = fakeSearch([]);
    await searchForClaim({
      provider: s2,
      policy,
      budget: budget(),
      query: "q1",
      reformulate: () => "q1 ",
    });
    expect(s2.calls).toHaveLength(1);
  });
  it("stops at the run's search cap and says so, without calling the backend", async () => {
    const b = budget(1);
    const s = fakeSearch([], []);
    const first = await searchForClaim({
      provider: s,
      policy,
      budget: b,
      query: "q1",
      reformulate: () => "q2",
    });
    expect(first.searches).toBe(1);
    expect(first.skipped).toBe("budget");
    const second = await searchForClaim({ provider: s, policy, budget: b, query: "other" });
    expect(second).toMatchObject({ searches: 0, skipped: "budget", hits: [] });
    expect(s.calls).toHaveLength(1);
    expect(b.searchesUsed).toBe(1);
    expect(b.searchCredits).toBe(1);
  });
});

describe("discoverUnlisted", () => {
  const hit = (n: number) => ({
    url: `https://site${n}.example/a`,
    title: `S${n}`,
    snippet: "private snippet",
  });
  const provider = (hits: ReturnType<typeof hit>[]) => ({
    id: "p",
    calls: [] as unknown[],
    async search(_q: string, o: unknown) {
      this.calls.push(o);
      return { hits, credits: 1 };
    },
  });
  it("asks without a domain filter, keeps the first five domains, returns no snippet", async () => {
    const p = provider(Array.from({ length: 8 }, (_, i) => hit(i)));
    const r = await discoverUnlisted({
      provider: p,
      policy,
      budget: new RunBudget({ maxTokens: 10, maxSearches: 3 }),
      query: "q",
    });
    expect(p.calls[0]).toMatchObject({ allowedDomains: [], discovery: true });
    expect(r.unlisted.map((u) => u.host)).toEqual(
      Array.from({ length: 5 }, (_, i) => `site${i}.example`),
    );
    expect(JSON.stringify(r)).not.toContain("private snippet");
  });
  it("does nothing without budget", async () => {
    const p = provider([hit(1)]);
    const r = await discoverUnlisted({
      provider: p,
      policy,
      budget: new RunBudget({ maxTokens: 10, maxSearches: 0 }),
      query: "q",
    });
    expect(r).toEqual({ unlisted: [], searches: 0 });
    expect(p.calls).toHaveLength(0);
  });
});
