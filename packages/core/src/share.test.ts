import { describe, expect, it } from "vitest";
import { MemoryStore } from "./store.js";
import { SHARE_ID_PATTERN, hashToken, newShareId, parseSharedResult, sameHash } from "./share.js";
import { fixtures } from "./fixtures/index.js";

describe("MemoryStore", () => {
  it("expires entries", () => {
    let t = 0;
    const s = new MemoryStore({ now: () => t });
    s.put("a", "x", 1000);
    expect(s.get("a")).toBe("x");
    t = 1000;
    expect(s.get("a")).toBeUndefined();
  });
  it("drops the oldest entries over the cap", () => {
    const s = new MemoryStore({ maxEntries: 2 });
    s.put("a", "1", 1e6);
    s.put("b", "2", 1e6);
    s.put("c", "3", 1e6);
    expect(s.get("a")).toBeUndefined();
    expect(s.get("c")).toBe("3");
  });
  it("deletes", () => {
    const s = new MemoryStore();
    s.put("a", "1", 1e6);
    expect(s.delete("a")).toBe(true);
    expect(s.delete("a")).toBe(false);
  });
});

describe("share helpers", () => {
  it("makes unique url-safe ids", () => {
    const ids = new Set(Array.from({ length: 200 }, newShareId));
    expect(ids.size).toBe(200);
    for (const id of ids) expect(id).toMatch(SHARE_ID_PATTERN);
  });
  it("hashes and compares tokens", async () => {
    const h = await hashToken("secret");
    expect(sameHash(h, await hashToken("secret"))).toBe(true);
    expect(sameHash(h, await hashToken("other"))).toBe(false);
    expect(sameHash(h, "short")).toBe(false);
  });
  it("accepts a real result and rejects junk", () => {
    const f = fixtures[0]!.result;
    expect(parseSharedResult(f)).toBeDefined();
    expect(parseSharedResult({ nope: 1 })).toBeUndefined();
    expect(parseSharedResult(null)).toBeUndefined();
  });
});
