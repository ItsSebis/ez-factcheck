import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { parseSourcePolicy } from "@ez-factcheck/core";
import { createApp } from "./app.js";
import { parseEnv } from "./env.js";

const policy = parseSourcePolicy(
  readFileSync(new URL("../../../config/sources.yaml", import.meta.url), "utf8"),
);
const headers = {
  "content-type": "application/json",
  "x-llm-provider": "openrouter",
  "x-llm-key": "sk-or-v1-abcdef0123456789abcdef",
};

const post = (app: ReturnType<typeof createApp>, body: unknown) =>
  app.request("/api/check", { method: "POST", headers, body: JSON.stringify(body) });

const never = async () => {
  throw new Error("the network must not be touched");
};

describe("POST /api/check with a URL or an image", () => {
  it("rejects bodies that are not exactly one of text, url, image", async () => {
    const app = createApp(parseEnv({}), { policy });
    for (const body of [
      {},
      { text: "a", url: "https://a.example/" },
      { url: 5 },
      { image: {} },
      [],
    ])
      expect((await post(app, body)).status).toBe(400);
  });

  it("SSRF through the endpoint: internal addresses end in a typed error and never reach the network", async () => {
    const app = createApp(parseEnv({ RATE_LIMIT_PER_MIN: "0" }), {
      policy,
      fetch: never,
      safeFetch: never,
    });
    for (const url of [
      "http://127.0.0.1/",
      "http://localhost/admin",
      "http://169.254.169.254/latest/meta-data/",
      "http://[::1]/",
      "http://2130706433/",
      "http://10.0.0.1:8080/",
      "file:///etc/passwd",
      "gopher://example.com/",
      "http://user:pw@example.com/",
    ]) {
      const res = await post(app, { url });
      expect(res.status).toBe(200);
      const text = await res.text();
      expect(text, url).toContain("ingest_failed");
      expect(text, url).not.toContain("event: result");
    }
  });

  it("fetches an allowed page through the injected connector and checks it", async () => {
    const seen: string[] = [];
    const safeFetch = async (url: string) => {
      seen.push(url);
      return new Response("<html><body><div id='root'></div></body></html>", {
        headers: { "content-type": "text/html" },
      });
    };
    const app = createApp(parseEnv({}), { policy, fetch: never, safeFetch });
    const text = await (await post(app, { url: "https://www.example.com/a" })).text();
    expect(seen).toEqual(["https://www.example.com/a"]);
    expect(text).toContain("event: stage");
    expect(text).toContain("fetching");
    expect(text).toContain("needs_javascript");
  });

  it("URL input is refused when the server has no connector", async () => {
    const app = createApp(parseEnv({}), { policy, fetch: never });
    const text = await (await post(app, { url: "https://www.example.com/a" })).text();
    expect(text).toContain("ingest_failed");
  });

  it("rejects images that are not images, without calling the provider", async () => {
    const app = createApp(parseEnv({}), { policy, fetch: never });
    const text = await (
      await post(app, {
        image: { dataBase64: btoa("<svg onload=alert(1)>"), mimeType: "image/png" },
      })
    ).text();
    expect(text).toContain("image_unsupported");
  });

  it("rejects oversized requests", async () => {
    const app = createApp(parseEnv({}), { policy, fetch: never });
    const res = await post(app, { image: { dataBase64: "A".repeat(7_000_000) } });
    expect(res.status).toBe(413);
  });
});
