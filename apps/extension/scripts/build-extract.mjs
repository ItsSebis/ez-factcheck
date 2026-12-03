// The page-text extractor is injected into pages as a classic script, so it is bundled on its own
// as a single self-contained file (the panel and the service worker are built by Vite).
import { build } from "esbuild";

await build({
  entryPoints: ["src/extract-entry.ts"],
  bundle: true,
  format: "iife",
  target: "chrome116",
  outfile: "dist/extract.js",
  logLevel: "warning",
  minify: true,
});
