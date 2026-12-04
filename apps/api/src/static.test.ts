import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { CSP, staticRoute } from "./static.js";

const dir = mkdtempSync(join(tmpdir(), "ezf-web-"));
mkdirSync(join(dir, "assets"));
writeFileSync(join(dir, "index.html"), "<html>INDEX</html>");
writeFileSync(join(dir, "assets", "app-abc123.js"), "console.log(1)");
writeFileSync(join(dir, "_headers"), "secret operator file");
afterAll(() => rmSync(dir, { recursive: true, force: true }));
const app = staticRoute(dir);

describe("static files", () => {
  it("serves index.html with the security headers", async () => {
    const res = await app.request("/");
    expect(await res.text()).toContain("INDEX");
    expect(res.headers.get("content-security-policy")).toBe(CSP);
    expect(res.headers.get("x-frame-options")).toBe("DENY");
    expect(res.headers.get("cache-control")).toBe("no-cache");
  });
  it("caches hashed assets for a year", async () => {
    const res = await app.request("/assets/app-abc123.js");
    expect(res.headers.get("content-type")).toContain("javascript");
    expect(res.headers.get("cache-control")).toContain("immutable");
  });
  it("falls back to index.html for app paths, but keeps /api a JSON 404", async () => {
    expect(await (await app.request("/some/page")).text()).toContain("INDEX");
    const api = await app.request("/api/whatever");
    expect(api.status).toBe(404);
    expect(((await api.json()) as { error: { kind: string } }).error.kind).toBe("not_found");
  });
  it("a missing file is a 404, not the HTML page; app paths without an extension still fall back", async () => {
    for (const p of ["/robots.txt", "/missing-icon.png", "/apple-touch-icon.png", "/a/b.js"]) {
      const res = await app.request(p);
      expect(res.status, p).toBe(404);
      expect(res.headers.get("content-type")).toContain("text/plain");
      expect(await res.text()).not.toContain("INDEX");
    }
    expect((await app.request("/legal")).status).toBe(200);
  });
  it("cannot reach anything outside the build folder or the _ files", async () => {
    for (const p of [
      "/../../etc/passwd",
      "/%2e%2e/%2e%2e/etc/passwd",
      "/_headers",
      "/assets/../../x",
    ]) {
      const body = await (await app.request(p)).text();
      expect(body).toContain("INDEX");
      expect(body).not.toContain("secret operator file");
    }
  });
  it("the Cloudflare _headers file carries the same policy", () => {
    const headers = readFileSync(new URL("../../web/public/_headers", import.meta.url), "utf8");
    expect(headers).toContain(`Content-Security-Policy: ${CSP}`);
  });
  it("refuses a folder without index.html", () => {
    expect(() => staticRoute(tmpdir() + "/does-not-exist-ezf")).toThrow();
  });
});
