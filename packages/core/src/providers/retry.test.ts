import { describe, expect, it } from "vitest";
import { z } from "zod";
import { retryingLLM, retryingSearch, withRetries } from "./retry.js";
import { ProviderError, type LLMProvider } from "./types.js";

const err = (kind: ConstructorParameters<typeof ProviderError>[0], retryAfter?: number) =>
  new ProviderError(
    kind,
    "p",
    "x",
    retryAfter === undefined ? {} : { retryAfterSeconds: retryAfter },
  );
const noSleep = () => {
  const waits: number[] = [];
  return { waits, sleep: async (ms: number) => void waits.push(ms), random: () => 0.5 };
};
/** Fails with each given error in turn, then succeeds. */
function flaky(errors: ProviderError[]) {
  let calls = 0;
  return {
    calls: () => calls,
    fn: async () => {
      const e = errors[calls++];
      if (e) throw e;
      return "ok";
    },
  };
}

describe("withRetries", () => {
  it("retries rate limits, server and network errors, with growing jittered waits", async () => {
    const n = noSleep();
    const f = flaky([err("rate_limited"), err("server")]);
    expect(await withRetries(f.fn, n)).toBe("ok");
    expect(f.calls()).toBe(3);
    expect(n.waits).toEqual([Math.floor(0.5 * 500), Math.floor(0.5 * 1000)]);
  });

  it("gives up after maxRetries and throws the last error", async () => {
    const n = noSleep();
    const f = flaky([err("server"), err("server"), err("network"), err("server")]);
    await expect(withRetries(f.fn, n)).rejects.toMatchObject({ kind: "network" });
    expect(f.calls()).toBe(3);
  });

  it("never retries errors that retrying cannot fix", async () => {
    for (const kind of [
      "invalid_key",
      "quota_exhausted",
      "bad_request",
      "model_not_found",
      "invalid_output",
      "content_blocked",
      "output_truncated",
      "unsupported_structured_output",
    ] as const) {
      const n = noSleep();
      const f = flaky([err(kind), err(kind)]);
      await expect(withRetries(f.fn, n)).rejects.toMatchObject({ kind });
      expect(f.calls(), kind).toBe(1);
      expect(n.waits).toEqual([]);
    }
  });

  it("retries a timeout only once", async () => {
    const f = flaky([err("timeout"), err("timeout"), err("timeout")]);
    await expect(withRetries(f.fn, noSleep())).rejects.toMatchObject({ kind: "timeout" });
    expect(f.calls()).toBe(2);
  });

  it("follows Retry-After, and gives up when the provider asks for too long", async () => {
    const n = noSleep();
    const f = flaky([err("rate_limited", 3)]);
    expect(await withRetries(f.fn, n)).toBe("ok");
    expect(n.waits).toEqual([3000]);
    const long = flaky([err("rate_limited", 120)]);
    await expect(withRetries(long.fn, noSleep())).rejects.toMatchObject({ kind: "rate_limited" });
    expect(long.calls()).toBe(1);
  });

  it("does not retry non-provider errors or after the caller aborted", async () => {
    let n = 0;
    await expect(
      withRetries(async () => {
        n++;
        throw new TypeError("bug");
      }, noSleep()),
    ).rejects.toThrow("bug");
    expect(n).toBe(1);
    const ctl = new AbortController();
    ctl.abort();
    const f = flaky([err("server")]);
    await expect(withRetries(f.fn, { ...noSleep(), signal: ctl.signal })).rejects.toMatchObject({
      kind: "server",
    });
    expect(f.calls()).toBe(1);
  });

  it("stops waiting when aborted during the wait", async () => {
    const ctl = new AbortController();
    const f = flaky([err("server"), err("server")]);
    await expect(
      withRetries(f.fn, { signal: ctl.signal, random: () => 1, sleep: async () => ctl.abort() }),
    ).rejects.toMatchObject({ kind: "server" });
    expect(f.calls()).toBe(1);
  });
});

describe("wrappers", () => {
  it("retryingLLM keeps id and vision flag and retries generateStructured", async () => {
    let calls = 0;
    const inner: LLMProvider = {
      id: "x",
      supportsVision: true,
      async generateStructured<T>() {
        if (calls++ === 0) throw err("server");
        return { data: { a: 1 } as T, usage: { inputTokens: 1, outputTokens: 1, reported: true } };
      },
    };
    const w = retryingLLM(inner, noSleep());
    expect(w.id).toBe("x");
    expect(w.supportsVision).toBe(true);
    const out = await w.generateStructured({
      model: "m",
      system: "s",
      input: "i",
      schema: z.object({ a: z.number() }),
      maxTokens: 10,
    });
    expect(out.data).toEqual({ a: 1 });
    expect(calls).toBe(2);
  });

  it("retryingSearch retries search", async () => {
    let calls = 0;
    const w = retryingSearch(
      {
        id: "t",
        async search() {
          if (calls++ === 0) throw err("network");
          return { hits: [], credits: 1 };
        },
      },
      noSleep(),
    );
    expect((await w.search("q", { allowedDomains: ["a.de"], max: 1 })).credits).toBe(1);
    expect(calls).toBe(2);
  });
});
