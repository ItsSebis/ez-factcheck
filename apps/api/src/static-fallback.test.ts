import { describe, expect, it } from "vitest";
import { isMissingFile, notFound } from "./static-fallback.js";

const html = () =>
  new Response("<html>", { headers: { "content-type": "text/html; charset=utf-8" } });
const png = () => new Response("x", { headers: { "content-type": "image/png" } });

describe("missing files on Workers", () => {
  it("HTML for a path that names a file is a missing file", () => {
    for (const p of ["/robots.txt", "/missing.png", "/a/b/icon.ico", "/.well-known.json"])
      expect(isMissingFile(p, html()), p).toBe(true);
  });
  it("a real file, an .html page and app paths without an extension are served as they are", () => {
    expect(isMissingFile("/favicon.ico", png())).toBe(false);
    expect(isMissingFile("/index.html", html())).toBe(false);
    expect(isMissingFile("/", html())).toBe(false);
    expect(isMissingFile("/legal", html())).toBe(false);
    expect(isMissingFile("/v1.2/legal", html())).toBe(false);
  });
  it("answers 404 as plain text", async () => {
    const r = notFound();
    expect(r.status).toBe(404);
    expect(r.headers.get("content-type")).toContain("text/plain");
  });
});
