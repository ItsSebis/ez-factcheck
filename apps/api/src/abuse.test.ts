import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { parseSourcePolicy } from "@ez-factcheck/core";
import { createApp } from "./app.js";
import { parseEnv } from "./env.js";
import { createLogger } from "./request-log.js";

const policy = parseSourcePolicy(
  readFileSync(new URL("../../../config/sources.yaml", import.meta.url), "utf8"),
);
const KEY = "sk-or-v1-abcdef0123456789abcdef";
const TEXT_SECRET = "Geheimer Satz über Herrn Mustermann in Musterstadt.";
const headers = (extra: Record<string, string> = {}) => ({
  "content-type": "application/json",
  "x-llm-provider": "openrouter",
  "x-llm-key": KEY,
  ...extra,
});
const check = (app: ReturnType<typeof createApp>, body: unknown, h = headers()) =>
  app.request("/api/check", { method: "POST", headers: h, body: JSON.stringify(body) });

/** Run a check to the end (an unread stream keeps its concurrency slot, as it should). */
const checkDone = async (app: ReturnType<typeof createApp>, body: unknown, h = headers()) => {
  const res = await check(app, body, h);
  await res.text();
  return res;
};

const completion = (obj: unknown) =>
  new Response(
    JSON.stringify({
      choices: [{ message: { content: JSON.stringify(obj) }, finish_reason: "stop" }],
      usage: { prompt_tokens: 1, completion_tokens: 1 },
    }),
    { headers: { "content-type": "application/json" } },
  );
const emptySegment = () => completion({ language: "de", statements: [] });

describe("rate limiting", () => {
  it("answers 429 with Retry-After after the burst, and 'too_many_requests' in the body", async () => {
    const app = createApp(parseEnv({ RATE_LIMIT_BURST: "3", RATE_LIMIT_PER_MIN: "6" }), {
      policy,
      fetch: async () => emptySegment(),
    });
    const codes: number[] = [];
    for (let i = 0; i < 5; i++) codes.push((await checkDone(app, { text: "x" })).status);
    expect(codes).toEqual([200, 200, 200, 429, 429]);
    const res = await check(app, { text: "x" }); // a 429 has a JSON body, read below
    expect(res.status).toBe(429);
    expect(Number(res.headers.get("retry-after"))).toBeGreaterThan(0);
    const body = (await res.json()) as { error: { kind: string } };
    expect(body.error.kind).toBe("too_many_requests");
  });

  it("limits /api/test-key separately and invalid requests still count (no free probing)", async () => {
    const app = createApp(parseEnv({ RATE_LIMIT_BURST: "1", RATE_LIMIT_PER_MIN: "6" }), {
      policy,
      fetch: async () => emptySegment(),
    });
    const bad = () => app.request("/api/test-key", { method: "POST" }); // no credentials: 400
    expect((await bad()).status).toBe(400);
    expect((await bad()).status).toBe(400); // burst is 2 for test-key
    expect((await bad()).status).toBe(429);
    // the check allowance is a different bucket
    expect((await checkDone(app, { text: "x" })).status).toBe(200);
  });

  it("is per client: trusted proxy headers separate callers, spoofed ones do not help", async () => {
    const mk = (hops: string) =>
      createApp(
        parseEnv({ RATE_LIMIT_BURST: "1", RATE_LIMIT_PER_MIN: "6", TRUSTED_PROXY_HOPS: hops }),
        {
          policy,
          fetch: async () => emptySegment(),
          socketAddress: () => "172.16.0.9",
        },
      );
    const as = (app: ReturnType<typeof createApp>, xff: string) =>
      checkDone(app, { text: "x" }, headers({ "x-forwarded-for": xff }));
    const behind = mk("1");
    expect((await as(behind, "198.51.100.1")).status).toBe(200);
    expect((await as(behind, "198.51.100.2")).status).toBe(200);
    expect((await as(behind, "198.51.100.1")).status).toBe(429);
    // spoof attempt: a fake leftmost entry changes nothing, the trusted (rightmost) one decides
    expect((await as(behind, "1.1.1.1, 198.51.100.1")).status).toBe(429);
    // not behind a proxy: the header is ignored, everyone shares the socket address
    const direct = mk("0");
    expect((await as(direct, "198.51.100.1")).status).toBe(200);
    expect((await as(direct, "198.51.100.2")).status).toBe(429);
  });

  it("RATE_LIMIT_PER_MIN=0 turns it off", async () => {
    const app = createApp(parseEnv({ RATE_LIMIT_PER_MIN: "0" }), {
      policy,
      fetch: async () => emptySegment(),
    });
    for (let i = 0; i < 20; i++) expect((await checkDone(app, { text: "x" })).status).toBe(200);
  });

  it("hosted mode halves the allowance", async () => {
    const app = createApp(
      parseEnv({ HOSTED_MODE: "true", RATE_LIMIT_BURST: "4", RATE_LIMIT_PER_MIN: "60" }),
      { policy, fetch: async () => emptySegment() },
    );
    const codes: number[] = [];
    for (let i = 0; i < 4; i++) codes.push((await checkDone(app, { text: "x" })).status);
    expect(codes).toEqual([200, 200, 429, 429]);
  });
});

describe("concurrency and deadlines", () => {
  /** A provider that never answers until released. */
  function stuckProvider() {
    const waiting: (() => void)[] = [];
    let released = false;
    const fetch = (_u: unknown, init?: RequestInit) =>
      new Promise<Response>((resolve, reject) => {
        if (released) return resolve(emptySegment());
        waiting.push(() => resolve(emptySegment()));
        init?.signal?.addEventListener("abort", () =>
          reject(new DOMException("aborted", "AbortError")),
        );
      });
    return {
      fetch,
      release: () => {
        released = true;
        waiting.splice(0).forEach((f) => f());
      },
    };
  }

  it("a second parallel check from the same client is refused; after the first ends a new one runs", async () => {
    const p = stuckProvider();
    const app = createApp(parseEnv({ RATE_LIMIT_PER_MIN: "0", MAX_CONCURRENT_PER_CLIENT: "1" }), {
      policy,
      fetch: p.fetch as never,
    });
    const first = check(app, { text: "Ein Satz." });
    await new Promise((r) => setTimeout(r, 20));
    const second = await check(app, { text: "x" });
    expect(second.status).toBe(429);
    expect(second.headers.get("retry-after")).toBeTruthy();
    p.release();
    const done = await first;
    await done.text();
    expect((await checkDone(app, { text: "x" })).status).toBe(200);
  });

  it("the global cap answers 503 'busy'", async () => {
    const p = stuckProvider();
    const app = createApp(
      parseEnv({
        RATE_LIMIT_PER_MIN: "0",
        MAX_CONCURRENT_CHECKS: "1",
        MAX_CONCURRENT_PER_CLIENT: "5",
      }),
      {
        policy,
        fetch: p.fetch as never,
        socketAddress: () => "x",
      },
    );
    const first = check(app, { text: "Ein Satz." });
    await new Promise((r) => setTimeout(r, 20));
    const second = await check(app, { text: "x" });
    expect(second.status).toBe(503);
    expect(((await second.json()) as { error: { kind: string } }).error.kind).toBe("busy");
    p.release();
    await (await first).text();
  });

  it("a stuck provider is stopped by the check deadline, with an error event, and frees the slot", async () => {
    const p = stuckProvider();
    const app = createApp(
      parseEnv({ RATE_LIMIT_PER_MIN: "0", MAX_CONCURRENT_PER_CLIENT: "1", CHECK_TIMEOUT_S: "1" }),
      { policy, fetch: p.fetch as never },
    );
    const t0 = Date.now();
    const res = await check(app, { text: "Ein Satz." });
    const text = await res.text();
    expect(Date.now() - t0).toBeLessThan(4000);
    expect(text).toContain("event: error");
    expect(text).toContain("timeout");
    p.release(); // later calls answer at once
    const again = await checkDone(app, { text: "x" });
    expect(again.status).toBe(200); // the slot was released by the deadline
  }, 10_000);
});

describe("logging stores no inputs", () => {
  it("log lines carry counts and kinds only: no text, URL, key, header or address", async () => {
    const lines: string[] = [];
    const app = createApp(parseEnv({ RATE_LIMIT_BURST: "20", RATE_LIMIT_PER_MIN: "60" }), {
      policy,
      logger: createLogger((l) => lines.push(l)),
      fetch: async () => emptySegment(),
      safeFetch: async () =>
        new Response("<html></html>", { headers: { "content-type": "text/html" } }),
      socketAddress: () => "203.0.113.77",
    });
    await (
      await check(
        app,
        { text: TEXT_SECRET },
        headers({ "x-forwarded-for": "198.51.100.5", "x-search-key": "tvly-secretsearchkey12345" }),
      )
    ).text();
    await (await check(app, { url: "https://secret-site.example/private/path?token=abc" })).text();
    await (await check(app, { image: { dataBase64: btoa("not an image") } })).text();
    await app.request("/api/does-not-exist-" + "geheim", { method: "POST", body: TEXT_SECRET });
    await check(app, "garbage{{{" as never);
    const all = lines.join("\n");
    expect(lines.length).toBeGreaterThan(4);
    for (const secret of [
      TEXT_SECRET,
      "Mustermann",
      "secret-site",
      "private/path",
      "token=abc",
      KEY,
      "tvly-secretsearchkey",
      "203.0.113.77",
      "198.51.100.5",
      "geheim",
      "garbage",
    ])
      expect(all, secret).not.toContain(secret);
    // every line is JSON with only the allowed fields
    const allowed = new Set([
      "ts",
      "event",
      "route",
      "status",
      "ms",
      "input",
      "outcome",
      "errorKind",
      "claims",
      "searches",
      "tokens",
      "usd",
      "scope",
      "name",
    ]);
    for (const l of lines)
      for (const k of Object.keys(JSON.parse(l))) expect(allowed.has(k), k).toBe(true);
    expect(lines.some((l) => JSON.parse(l).event === "check")).toBe(true);
  });

  it("a crash returns a fixed 500 and logs only the error class", async () => {
    const lines: string[] = [];
    const app = createApp(parseEnv({}), {
      policy,
      logger: createLogger((l) => lines.push(l)),
      socketAddress: () => {
        throw new RangeError(`boom with secret ${TEXT_SECRET}`);
      },
    });
    const res = await check(app, { text: "x" });
    expect(res.status).toBe(500);
    const body = await res.text();
    expect(body).not.toContain(TEXT_SECRET);
    expect(lines.join("\n")).not.toContain(TEXT_SECRET);
    expect(lines.join("\n")).toContain("RangeError");
  });
});

describe("response hygiene", () => {
  it("sets security headers on every API response, errors included", async () => {
    const app = createApp(parseEnv({}), { policy });
    for (const res of [
      await app.request("/api/health"),
      await app.request("/api/nope"),
      await app.request("/api/test-key", { method: "POST" }),
    ]) {
      expect(res.headers.get("x-content-type-options")).toBe("nosniff");
      expect(res.headers.get("cache-control")).toBe("no-store");
      expect(res.headers.get("x-frame-options")).toBe("DENY");
      expect(res.headers.get("referrer-policy")).toBe("no-referrer");
    }
  });
  it("unknown routes answer JSON 404", async () => {
    const app = createApp(parseEnv({}), { policy });
    const res = await app.request("/api/nope");
    expect(res.status).toBe(404);
    expect(((await res.json()) as { error: { kind: string } }).error.kind).toBe("not_found");
  });
});
