import { describe, expect, it } from "vitest";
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
});
