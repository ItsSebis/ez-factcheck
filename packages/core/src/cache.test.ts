import { describe, expect, it } from "vitest";
import { MemoryClaimCache, claimCacheKey, normalizeClaimText, type CachedClaim } from "./cache.js";

const models = { extract: "a", verify: "b", judge: "c" };
const base = {
  text: "Die Arbeitslosenquote lag 2023 bei 5,7 Prozent.",
  language: "de",
  refPeriod: "2023",
  policyVersion: "v1",
  models,
};
const entry: CachedClaim = {
  verdict: "true",
  confidence: "medium",
  explanation: "Bestätigt.",
  sources: [],
};

describe("claim cache key", () => {
  it("is a SHA-256 hex digest that does not contain the claim", async () => {
    const k = await claimCacheKey(base);
    expect(k).toMatch(/^[0-9a-f]{64}$/);
    expect(k).not.toContain("arbeitslos");
  });
  it("ignores case, spacing and punctuation", async () => {
    const k = await claimCacheKey(base);
    expect(
      await claimCacheKey({
        ...base,
        text: "  die ARBEITSLOSENQUOTE   lag 2023 bei 5,7 Prozent  ",
      }),
    ).toBe(k);
    expect(
      await claimCacheKey({ ...base, text: "„Die Arbeitslosenquote lag 2023 bei 5,7 Prozent“!" }),
    ).toBe(k);
  });
  it("differs when anything that changes the answer differs", async () => {
    const k = await claimCacheKey(base);
    const others = [
      { ...base, text: "Die Arbeitslosenquote lag 2023 bei 5,8 Prozent." },
      { ...base, language: "en" },
      { ...base, refPeriod: "present" },
      { ...base, refPeriod: undefined },
      { ...base, policyVersion: "v2" },
      { ...base, models: { ...models, verify: "x" } },
      { ...base, models: { ...models, judge: "x" } },
    ];
    for (const o of others) expect(await claimCacheKey(o)).not.toBe(k);
  });
  it("normalisation keeps numbers and decimals", () => {
    expect(normalizeClaimText("Es sind 5,7 % (2023)!")).toBe("es sind 5,7 % 2023");
  });
});

describe("MemoryClaimCache", () => {
  it("returns stored entries until they expire", () => {
    let t = 1000;
    const c = new MemoryClaimCache({ ttlMs: 500, maxEntries: 10, now: () => t });
    c.set("k", entry);
    expect(c.get("k")).toEqual(entry);
    t += 499;
    expect(c.get("k")).toEqual(entry);
    t += 2;
    expect(c.get("k")).toBeUndefined();
    expect(c.size).toBe(0);
  });
  it("evicts the least recently used entry beyond maxEntries", () => {
    const c = new MemoryClaimCache({ ttlMs: 10_000, maxEntries: 2 });
    c.set("a", entry);
    c.set("b", entry);
    c.get("a"); // a is now more recent than b
    c.set("c", entry);
    expect(c.get("b")).toBeUndefined();
    expect(c.get("a")).toBeDefined();
    expect(c.get("c")).toBeDefined();
  });
});
