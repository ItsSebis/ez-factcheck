import { describe, expect, it } from "vitest";
import { RequestLimitError } from "@ez-factcheck/core";
import { limitFetch } from "./limit-fetch.js";

describe("limitFetch", () => {
  it("never runs more than the cap at once, and finishes everything", async () => {
    let active = 0;
    let peak = 0;
    const inner = (async () => {
      active++;
      peak = Math.max(peak, active);
      await new Promise((r) => setTimeout(r, 5));
      active--;
      return new Response("ok", { status: 201 });
    }) as typeof fetch;
    const f = limitFetch(inner, 3);
    const all = await Promise.all(Array.from({ length: 12 }, () => f("https://x.test/")));
    expect(peak).toBe(3);
    expect(all).toHaveLength(12);
    expect(all[0]?.status).toBe(201);
    expect(await all[0]?.text()).toBe("ok");
  });
  it("frees the slot when a request fails", async () => {
    let calls = 0;
    const inner = (async () => {
      if (++calls === 1) throw new TypeError("fetch failed");
      return new Response("fine");
    }) as typeof fetch;
    const f = limitFetch(inner, 1);
    await expect(f("https://x.test/")).rejects.toThrow("fetch failed");
    expect(await (await f("https://x.test/")).text()).toBe("fine");
  });
  it("fails with RequestLimitError once the allowance is used, without calling out", async () => {
    let calls = 0;
    const inner = (async () => {
      calls++;
      return new Response("ok");
    }) as typeof fetch;
    const a = { used: 0, limit: 2 };
    const f = limitFetch(inner, 5, () => a);
    await f("https://x.test/");
    await f("https://x.test/");
    await expect(f("https://x.test/")).rejects.toBeInstanceOf(RequestLimitError);
    expect(calls).toBe(2);
  });
  it("does not count outside a request", async () => {
    const inner = (async () => new Response("ok")) as typeof fetch;
    const f = limitFetch(inner, 5, () => undefined);
    for (let i = 0; i < 5; i++) await f("https://x.test/");
  });
});
