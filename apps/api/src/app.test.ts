import { describe, expect, it } from "vitest";
import { createApp } from "./app.js";
import { parseEnv } from "./env.js";

describe("api", () => {
  const app = createApp(parseEnv({}));

  it("GET /api/health", async () => {
    const res = await app.request("/api/health");
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true, name: "EZ-Factcheck" });
  });

  it("hosted mode is off by default", async () => {
    const res = await app.request("/api/config");
    expect(await res.json()).toMatchObject({ hostedMode: false });
  });

  it("rejects invalid env", () => {
    expect(() => parseEnv({ PORT: "abc" })).toThrow(/Invalid environment/);
  });
});
