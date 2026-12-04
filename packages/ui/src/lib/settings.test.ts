import { describe, expect, it } from "vitest";
import {
  DEFAULT_SETTINGS,
  clearKeys,
  effectiveModels,
  hasSearch,
  loadSettings,
  saveSettings,
  type Settings,
} from "./settings";
import { credentialHeaders, createSseParser } from "./api";

function memoryStore() {
  const m = new Map<string, string>();
  return {
    m,
    getItem: (k: string) => m.get(k) ?? null,
    setItem: (k: string, v: string) => void m.set(k, v),
    removeItem: (k: string) => void m.delete(k),
  };
}
const mk = () => ({ local: memoryStore(), session: memoryStore() });
const withKeys: Settings = {
  ...DEFAULT_SETTINGS,
  llmKey: "sk-or-SECRET-1",
  searchKey: "tvly-SECRET-2",
};

describe("settings storage", () => {
  it("keeps keys in sessionStorage only by default", () => {
    const s = mk();
    saveSettings(s, withKeys);
    expect([...s.local.m.values()].join()).not.toContain("SECRET");
    expect([...s.session.m.values()].join()).toContain("SECRET-1");
    expect(loadSettings(s)).toEqual(withKeys);
  });

  it("remembers keys on the device only when asked, and leaves no copy in the session", () => {
    const s = mk();
    saveSettings(s, { ...withKeys, remember: true });
    expect([...s.local.m.values()].join()).toContain("SECRET-1");
    expect([...s.session.m.values()].join()).not.toContain("SECRET");
    expect(loadSettings(s).llmKey).toBe("sk-or-SECRET-1");
    // switching remember off moves the keys out of localStorage
    saveSettings(s, { ...withKeys, remember: false });
    expect([...s.local.m.values()].join()).not.toContain("SECRET");
  });

  it("remembers the SearXNG address as a preference (not a key), and hasSearch knows what counts as set up", () => {
    const s = mk();
    saveSettings(s, { ...withKeys, searchProvider: "searxng", searchUrl: "https://s.example.org" });
    expect([...s.local.m.values()].join()).toContain("https://s.example.org");
    expect(loadSettings(s).searchUrl).toBe("https://s.example.org");
    clearKeys(s);
    expect(loadSettings(s).searchUrl).toBe("https://s.example.org"); // removing keys leaves it
    const base = { ...DEFAULT_SETTINGS };
    expect(hasSearch({ ...base, searchKey: "k" })).toBe(true);
    expect(hasSearch(base)).toBe(false);
    expect(hasSearch({ ...base, searchProvider: "searxng" })).toBe(false);
    expect(
      hasSearch({ ...base, searchProvider: "searxng", searchUrl: "https://s.example.org" }),
    ).toBe(true);
    // a key alone does not make SearXNG usable, and the address alone does not make Tavily usable
    expect(hasSearch({ ...base, searchProvider: "searxng", searchKey: "k" })).toBe(false);
    expect(hasSearch({ ...base, searchUrl: "https://s.example.org" })).toBe(false);
  });

  it("clearKeys removes keys from both stores but keeps preferences", () => {
    const s = mk();
    saveSettings(s, { ...withKeys, provider: "gemini", remember: true });
    clearKeys(s);
    const loaded = loadSettings(s);
    expect(loaded.llmKey).toBe("");
    expect(loaded.provider).toBe("gemini");
    // The search provider is a preference, kept in local storage, and defaults to Tavily.
    saveSettings(s, { ...withKeys, searchProvider: "brave" });
    expect(loadSettings(s).searchProvider).toBe("brave");
    expect(loadSettings({ local: memoryStore(), session: memoryStore() }).searchProvider).toBe(
      "tavily",
    );
  });

  it("survives corrupt storage", () => {
    const s = mk();
    s.local.setItem("ezfc.prefs", "{not json");
    expect(loadSettings(s)).toEqual(DEFAULT_SETTINGS);
  });

  it("falls back to preset models; overrides win", () => {
    expect(effectiveModels(DEFAULT_SETTINGS).verify).toBe("anthropic/claude-haiku-5.5");
    const s = { ...DEFAULT_SETTINGS, models: { extract: "", verify: " my/model ", judge: "" } };
    expect(effectiveModels(s).verify).toBe("my/model");
  });

  it("sends keys only as request headers, omitting an empty search key", () => {
    const h = credentialHeaders({ ...withKeys, searchKey: "" });
    expect(h["x-llm-key"]).toBe("sk-or-SECRET-1");
    expect(h["x-search-key"]).toBeUndefined();
    expect(h["x-llm-provider"]).toBe("openrouter");
    expect(h["x-search-provider"]).toBe("tavily");
    expect(credentialHeaders({ ...withKeys, searchProvider: "brave" })["x-search-provider"]).toBe(
      "brave",
    );
    // SearXNG: the instance address travels too (only for SearXNG), the key is optional.
    const sx = credentialHeaders({
      ...withKeys,
      searchProvider: "searxng",
      searchUrl: " https://search.example.org ",
      searchKey: "",
    });
    expect(sx["x-search-provider"]).toBe("searxng");
    expect(sx["x-search-url"]).toBe("https://search.example.org");
    expect(sx["x-search-key"]).toBeUndefined();
    expect(
      credentialHeaders({ ...withKeys, searchUrl: "https://x.example.org" })["x-search-url"],
    ).toBeUndefined();
  });
});

describe("SSE parser", () => {
  it("handles events split across chunks, CRLF, comments and multi-line data", () => {
    const got: [string, string][] = [];
    const feed = createSseParser((e, d) => got.push([e, d]));
    feed('event: stage\ndata: {"a"');
    feed(":1}\n\n: keepalive\n\nevent: result\r\ndata: x\r\ndata: y\r\n\r\n");
    feed("data: only-data\n\n");
    expect(got).toEqual([
      ["stage", '{"a":1}'],
      ["result", "x\ny"],
      ["message", "only-data"],
    ]);
  });
});
