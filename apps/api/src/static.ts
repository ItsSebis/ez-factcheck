import { readdirSync, readFileSync, statSync } from "node:fs";
import { extname, join, relative, sep } from "node:path";
import { Hono } from "hono";

const TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon",
  ".json": "application/json; charset=utf-8",
  ".webmanifest": "application/manifest+json",
  ".txt": "text/plain; charset=utf-8",
  ".woff2": "font/woff2",
};

/** Scripts only from this origin; images may be blob: or data: (screenshot previews). Same text as apps/web/public/_headers (a test compares them). */
export const CSP =
  "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; " +
  "img-src 'self' data: blob:; connect-src 'self'; object-src 'none'; " +
  "base-uri 'none'; form-action 'self'; frame-ancestors 'none'";

/**
 * The web app is built into plain files. Everything is read into memory once at start, so a request
 * can only ever reach a file that was in the build folder: there is no path to resolve and nothing
 * to traverse. Unknown paths without a file extension get index.html (the app routes in the URL hash,
 * but a refresh or an old link must not 404). A missing path that names a file (robots.txt, a
 * missing icon) is a plain 404, so browsers and crawlers do not receive HTML where they expect a
 * file; unknown /api paths stay a JSON 404.
 */
export function staticRoute(dir: string): Hono {
  const files = new Map<string, { body: Uint8Array; type: string; immutable: boolean }>();
  const walk = (d: string) => {
    for (const name of readdirSync(d)) {
      const full = join(d, name);
      if (statSync(full).isDirectory()) walk(full);
      else if (!name.startsWith("_")) {
        // Files starting with "_" (such as _headers, for Cloudflare) are not for visitors.
        const url = `/${relative(dir, full).split(sep).join("/")}`;
        files.set(url, {
          body: readFileSync(full),
          type: TYPES[extname(name)] ?? "application/octet-stream",
          // Vite puts a content hash in every file name under /assets.
          immutable: url.startsWith("/assets/"),
        });
      }
    }
  };
  walk(dir);
  const index = files.get("/index.html");
  if (!index) throw new Error(`No index.html in ${dir}: build the web app first.`);

  const app = new Hono();
  app.get("/*", (c) => {
    const path = new URL(c.req.url).pathname;
    if (path === "/api" || path.startsWith("/api/"))
      return c.json({ error: { kind: "not_found", message: "Not found." } }, 404);
    const known = files.get(path);
    if (!known && extname(path) !== "")
      return new Response("Not found", {
        status: 404,
        headers: {
          "content-type": "text/plain; charset=utf-8",
          "x-content-type-options": "nosniff",
        },
      });
    const file = known ?? index;
    const html = file === index;
    const headers: Record<string, string> = {
      "content-type": file.type,
      "x-content-type-options": "nosniff",
      "referrer-policy": "no-referrer",
      "cache-control": file.immutable ? "public, max-age=31536000, immutable" : "no-cache",
    };
    if (html) {
      headers["x-frame-options"] = "DENY";
      headers["content-security-policy"] = CSP;
    }
    return new Response(file.body as BodyInit, { headers });
  });
  return app;
}
