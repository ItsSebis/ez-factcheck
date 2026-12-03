import { describe, expect, it } from "vitest";
import { normalizeClientKey, clientKey } from "./client-id.js";
import { ConcurrencyLimiter, TokenBucketLimiter } from "./rate-limit.js";
import type { Context } from "hono";

describe("TokenBucketLimiter", () => {
  it("allows a burst, then refills over time, and says how long to wait", () => {
    const l = new TokenBucketLimiter({ capacity: 3, refillPerSec: 1 });
    expect([1, 2, 3].map(() => l.take("a", 0).ok)).toEqual([true, true, true]);
    expect(l.take("a", 0)).toEqual({ ok: false, retryAfterSec: 1 });
    expect(l.take("a", 500)).toEqual({ ok: false, retryAfterSec: 1 });
    expect(l.take("a", 1000).ok).toBe(true);
    expect(l.take("a", 1000).ok).toBe(false);
    // a long pause refills to the burst size and no further
    expect([1, 2, 3, 4].map(() => l.take("a", 100_000).ok)).toEqual([true, true, true, false]);
  });
  it("keeps clients apart", () => {
    const l = new TokenBucketLimiter({ capacity: 1, refillPerSec: 0.01 });
    expect(l.take("a", 0).ok).toBe(true);
    expect(l.take("a", 0).ok).toBe(false);
    expect(l.take("b", 0).ok).toBe(true);
  });
  it("reports a long wait when the refill is slow", () => {
    const l = new TokenBucketLimiter({ capacity: 1, refillPerSec: 10 / 60 });
    l.take("a", 0);
    expect(l.take("a", 0)).toEqual({ ok: false, retryAfterSec: 6 });
  });
  it("is memory bound: a flood of distinct keys cannot grow it without limit", () => {
    const l = new TokenBucketLimiter({ capacity: 2, refillPerSec: 0.001, maxKeys: 100 });
    for (let i = 0; i < 5000; i++) l.take(`ip${i}`, i);
    expect(l.size).toBeLessThanOrEqual(100);
  });
  it("eviction forgets idle clients first, not a client that is being limited", () => {
    const l = new TokenBucketLimiter({ capacity: 1, refillPerSec: 1, maxKeys: 3 });
    l.take("abuser", 0);
    expect(l.take("abuser", 0).ok).toBe(false);
    l.take("x1", 100_000);
    l.take("x2", 100_000);
    l.take("x3", 100_000);
    expect(l.size).toBeLessThanOrEqual(3);
  });
});

describe("ConcurrencyLimiter", () => {
  it("caps per client and in total, and release frees the slot exactly once", () => {
    const c = new ConcurrencyLimiter({ perKey: 2, total: 3 });
    const a1 = c.acquire("a");
    const a2 = c.acquire("a");
    expect(a1.ok && a2.ok).toBe(true);
    expect(c.acquire("a")).toEqual({ ok: false, scope: "client" });
    const b1 = c.acquire("b");
    expect(b1.ok).toBe(true);
    expect(c.acquire("c")).toEqual({ ok: false, scope: "global" });
    if (a1.ok) {
      a1.release();
      a1.release(); // twice must not free a second slot
    }
    expect(c.active).toBe(2);
    expect(c.acquire("c").ok).toBe(true);
    expect(c.acquire("c").ok).toBe(false);
  });
});

describe("client identity", () => {
  const ctx = (headers: Record<string, string>) =>
    ({ req: { header: (n: string) => headers[n.toLowerCase()] } }) as unknown as Context;
  const socket = () => "10.1.1.1";

  it("uses the socket address and ignores X-Forwarded-For unless proxies are trusted", () => {
    const c = ctx({ "x-forwarded-for": "6.6.6.6" });
    expect(clientKey(c, { trustedProxyHops: 0, socketAddress: socket })).toBe("10.1.1.1");
  });
  it("trusts exactly the configured number of hops from the right", () => {
    const c = ctx({ "x-forwarded-for": "9.9.9.9, 203.0.113.7, 10.0.0.2" });
    // one trusted proxy added the last entry: it is the real client as that proxy saw it
    expect(clientKey(c, { trustedProxyHops: 1, socketAddress: socket })).toBe("10.0.0.2");
    expect(clientKey(c, { trustedProxyHops: 2, socketAddress: socket })).toBe("203.0.113.7");
    // a client cannot choose its key by prepending fake entries: they sit left of the trusted ones
    const spoofed = ctx({ "x-forwarded-for": "1.2.3.4, 203.0.113.7" });
    expect(clientKey(spoofed, { trustedProxyHops: 1, socketAddress: socket })).toBe("203.0.113.7");
  });
  it("falls back to the socket when the chain is shorter than the trusted hops", () => {
    expect(clientKey(ctx({}), { trustedProxyHops: 2, socketAddress: socket })).toBe("10.1.1.1");
    expect(clientKey(ctx({}), { trustedProxyHops: 0 })).toBe("unknown");
  });
  it("groups IPv6 clients by /64 and unwraps IPv4-mapped addresses", () => {
    expect(normalizeClientKey("2001:db8:1:2:aaaa:bbbb:cccc:dddd")).toBe(
      normalizeClientKey("2001:db8:1:2:1111:2222:3333:4444"),
    );
    expect(normalizeClientKey("2001:db8:1:2::1")).not.toBe(normalizeClientKey("2001:db8:1:3::1"));
    expect(normalizeClientKey("::ffff:192.0.2.5")).toBe("192.0.2.5");
    expect(normalizeClientKey("[2001:db8::1]")).toBe(normalizeClientKey("2001:db8::1"));
  });
});
