/**
 * On Cloudflare the static assets run in "single-page-application" mode: every path that is not a
 * file gets index.html with status 200. That is right for app paths (a refresh or an old link must
 * not 404) and wrong for a path that names a file (/robots.txt, a missing icon), where browsers and
 * crawlers expect a 404. The Worker runs for such paths (see run_worker_first in wrangler.jsonc),
 * asks the assets, and turns "HTML for a path with a file extension" into a plain 404.
 * The Node server does the same in static.ts.
 */
export function isMissingFile(pathname: string, res: Response): boolean {
  const last = pathname.split("/").pop() ?? "";
  const dot = last.lastIndexOf(".");
  if (dot <= 0 && !(dot === 0 && last.length > 1)) return false; // no extension
  const ext = last.slice(dot).toLowerCase();
  if (ext === ".html") return false;
  return (res.headers.get("content-type") ?? "").toLowerCase().startsWith("text/html");
}

export function notFound(): Response {
  return new Response("Not found", {
    status: 404,
    headers: { "content-type": "text/plain; charset=utf-8", "x-content-type-options": "nosniff" },
  });
}
