import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { fixtures, parseSourcePolicy, type Result } from "@ez-factcheck/core";
import { createApp } from "./app.js";
import { parseEnv } from "./env.js";
import { createLogger } from "./request-log.js";
import { createSqliteStore } from "./sqlite-store.js";

const policy = parseSourcePolicy(
  readFileSync(new URL("../../../config/sources.yaml", import.meta.url), "utf8"),
);
const result = fixtures[0]!.result;
const json = (body: unknown) => ({
  method: "POST",
  headers: { "content-type": "application/json" },
  body: typeof body === "string" ? body : JSON.stringify(body),
});
const make = (
  env: Record<string, string> = {},
  opts: Parameters<typeof createApp>[1] = { policy },
) => createApp(parseEnv({ RATE_LIMIT_PER_MIN: "0", ...env }), opts);

describe("share links", () => {
  it("creates, reads and deletes a link", async () => {
    const app = make();
    const res = await app.request("/api/share", json({ result, ttlDays: 3 }));
    expect(res.status).toBe(201);
    const made = (await res.json()) as { id: string; expiresAt: string; deleteToken: string };
    expect(made.id).toMatch(/^[A-Za-z0-9_-]{22}$/);
    const days = (Date.parse(made.expiresAt) - Date.now()) / 86_400_000;
    expect(days).toBeGreaterThan(2.99);
    expect(days).toBeLessThan(3.01);

    const got = await app.request(`/api/share/${made.id}`);
    expect(got.status).toBe(200);
    expect(got.headers.get("x-robots-tag")).toContain("noindex");
    expect(((await got.json()) as { result: Result }).result.summary).toBe(result.summary);

    const wrong = await app.request(`/api/share/${made.id}`, {
      method: "DELETE",
      headers: { "x-delete-token": "nope" },
    });
    expect(wrong.status).toBe(403);
    const none = await app.request(`/api/share/${made.id}`, { method: "DELETE" });
    expect(none.status).toBe(403);
    const del = await app.request(`/api/share/${made.id}`, {
      method: "DELETE",
      headers: { "x-delete-token": made.deleteToken },
    });
    expect(del.status).toBe(200);
    expect((await app.request(`/api/share/${made.id}`)).status).toBe(404);
  });

  it("caps the lifetime and uses the default", async () => {
    const app = make({ SHARE_MAX_TTL_DAYS: "5", SHARE_DEFAULT_TTL_DAYS: "7" });
    const a = (await (await app.request("/api/share", json({ result, ttlDays: 90 }))).json()) as {
      expiresAt: string;
    };
    const b = (await (await app.request("/api/share", json({ result }))).json()) as {
      expiresAt: string;
    };
    for (const x of [a, b]) {
      const days = (Date.parse(x.expiresAt) - Date.now()) / 86_400_000;
      expect(days).toBeLessThan(5.01);
    }
  });

  it("is off when the maximum is 0", async () => {
    const app = make({ SHARE_MAX_TTL_DAYS: "0" });
    expect((await app.request("/api/share", json({ result }))).status).toBe(404);
    const cfg = (await (await app.request("/api/config")).json()) as {
      share: { enabled: boolean };
    };
    expect(cfg.share.enabled).toBe(false);
  });

  it("rejects anything that is not a valid result", async () => {
    const app = make();
    for (const body of [
      "{not json",
      {},
      { result: { summary: "x" } },
      { result, ttlDays: -1 },
      { result, ttlDays: 1.5 },
    ]) {
      expect((await app.request("/api/share", json(body))).status).toBe(400);
    }
  });

  it("refuses a javascript: source link", async () => {
    const app = make();
    const bad = structuredClone(result);
    const claim = bad.claims.find((c) => c.sources.length > 0)!;
    claim.sources[0]!.url = "javascript:alert(1)";
    expect((await app.request("/api/share", json({ result: bad }))).status).toBe(400);
  });

  it("refuses an oversized body", async () => {
    const app = make();
    const big = { result, pad: "x".repeat(300 * 1024) };
    expect((await app.request("/api/share", json(big))).status).toBe(413);
  });

  it("answers 404 for malformed or unknown ids without touching the store", async () => {
    const app = make();
    for (const id of ["short", "x".repeat(22), "../../etc/passwd", "a".repeat(200)]) {
      expect((await app.request(`/api/share/${encodeURIComponent(id)}`)).status).toBe(404);
    }
  });

  it("expires links", async () => {
    const app = make();
    const made = (await (await app.request("/api/share", json({ result, ttlDays: 1 }))).json()) as {
      id: string;
    };
    expect((await app.request(`/api/share/${made.id}`)).status).toBe(200);
    const real = Date.now;
    Date.now = () => real() + 2 * 86_400_000;
    try {
      expect((await app.request(`/api/share/${made.id}`)).status).toBe(404);
    } finally {
      Date.now = real;
    }
  });

  it("rate-limits creation", async () => {
    const app = make({ RATE_LIMIT_PER_MIN: "1", RATE_LIMIT_BURST: "2" });
    const codes: number[] = [];
    let message = "";
    for (let i = 0; i < 4; i++) {
      const res = await app.request("/api/share", json({ result }));
      codes.push(res.status);
      if (res.status === 429)
        message = ((await res.json()) as { error: { message: string } }).error.message;
    }
    expect(codes).toContain(429);
    expect(message).toMatch(/^Too many share requests\./); // not "checks"
  });

  it("logs no content and stores no request data", async () => {
    const lines: string[] = [];
    const app = make({}, { policy, logger: createLogger((l) => lines.push(l)) });
    const made = (await (
      await app.request("/api/share", {
        ...json({ result }),
        headers: { "content-type": "application/json", "x-llm-key": "sk-secret-0123456789abcdef" },
      })
    ).json()) as { id: string };
    await app.request(`/api/share/${made.id}`);
    const log = lines.join("\n");
    expect(log).not.toContain(made.id);
    expect(log).not.toContain("sk-secret");
    expect(log).not.toContain(result.summary);
  });
});

describe("sqlite store", () => {
  const dir = mkdtempSync(join(tmpdir(), "ezf-"));
  afterAll(() => rmSync(dir, { recursive: true, force: true }));

  it("keeps links across a restart and expires them", async () => {
    const file = join(dir, "share.db");
    let t = 1_000_000;
    const a = createApp(parseEnv({ RATE_LIMIT_PER_MIN: "0" }), {
      policy,
      store: createSqliteStore(file, 100, () => t),
    });
    const made = (await (await a.request("/api/share", json({ result }))).json()) as {
      id: string;
    };
    const b = createApp(parseEnv({ RATE_LIMIT_PER_MIN: "0" }), {
      policy,
      store: createSqliteStore(file, 100, () => t),
    });
    expect((await b.request(`/api/share/${made.id}`)).status).toBe(200);
    // the store's clock is injected: past its expiry the row is gone even if the route's check passes
    t += 40 * 86_400_000;
    const c = createApp(parseEnv({ RATE_LIMIT_PER_MIN: "0" }), {
      policy,
      store: createSqliteStore(file, 100, () => t),
    });
    expect((await c.request(`/api/share/${made.id}`)).status).toBe(404);
  });

  it("caps the number of rows, oldest first", () => {
    const s = createSqliteStore(join(dir, "cap.db"), 2);
    s.put("a", "1", 1e9);
    s.put("b", "2", 1e9);
    s.put("c", "3", 1e9);
    expect(s.get("a")).toBeUndefined();
    expect(s.get("c")).toBe("3");
  });
});
