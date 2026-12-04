import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { parseSourcePolicy } from "@ez-factcheck/core";
import { createApp } from "./app.js";
import { parseEnv } from "./env.js";

const policy = parseSourcePolicy(
  readFileSync(new URL("../../../config/sources.yaml", import.meta.url), "utf8"),
);

describe("api", () => {
  const app = createApp(parseEnv({}), { policy });

  it("GET /api/health", async () => {
    const res = await app.request("/api/health");
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true, name: "EZ-Factcheck" });
  });

  it("hosted mode is off by default", async () => {
    const res = await app.request("/api/config");
    expect(await res.json()).toMatchObject({ hostedMode: false });
  });

  it("config says whether link input is available: only with a safe fetcher", async () => {
    expect(await (await app.request("/api/config")).json()).toMatchObject({ urlInput: false });
    const withFetch = createApp(parseEnv({}), {
      policy,
      safeFetch: (async () => new Response("")) as never,
    });
    expect(await (await withFetch.request("/api/config")).json()).toMatchObject({
      urlInput: true,
    });
  });

  it("rejects invalid env", () => {
    expect(() => parseEnv({ PORT: "abc" })).toThrow(/Invalid environment/);
  });

  describe("POST /api/check", () => {
    const KEY = "sk-secret-key-1234567890";
    const post = (
      body: unknown,
      headers: Record<string, string> = {},
      a = app,
    ): Promise<Response> =>
      Promise.resolve(
        a.request("/api/check", {
          method: "POST",
          headers: { "content-type": "application/json", ...headers },
          body: typeof body === "string" ? body : JSON.stringify(body),
        }),
      );
    const ok = { "x-llm-provider": "openrouter", "x-llm-key": KEY };

    it("needs a known provider", async () => {
      const res = await post({ text: "x" }, { "x-llm-key": KEY });
      expect(res.status).toBe(400);
    });

    it("needs a key", async () => {
      const res = await post({ text: "x" }, { "x-llm-provider": "gemini" });
      expect(res.status).toBe(401);
    });

    it("needs a JSON body with text", async () => {
      expect((await post("nope", ok)).status).toBe(400);
      expect((await post({ txt: "x" }, ok)).status).toBe(400);
    });

    it("streams an error event for empty input", async () => {
      const res = await post({ text: "   " }, ok);
      expect(res.status).toBe(200);
      expect(res.headers.get("content-type")).toContain("text/event-stream");
      const text = await res.text();
      expect(text).toContain("event: error");
      expect(text).toContain("empty_input");
    });

    it("streams events and never echoes the key, even if a provider does", async () => {
      const fetchFn = async () =>
        new Response(JSON.stringify({ error: { message: `bad key ${KEY}` } }), {
          status: 401,
          headers: { "content-type": "application/json" },
        });
      const a = createApp(parseEnv({}), { policy, fetch: fetchFn });
      const res = await post({ text: "Die Arbeitslosenquote lag 2023 bei 5,7 Prozent." }, ok, a);
      const text = await res.text();
      expect(text).toContain("event: stage");
      expect(text).toContain("event: error");
      expect(text).toContain("invalid_key");
      expect(text).not.toContain(KEY);
    });
  });
});
