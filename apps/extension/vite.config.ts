import { readFileSync } from "node:fs";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { defineConfig } from "vitest/config";
import { buildManifest } from "./src/manifest";

const version = (
  JSON.parse(readFileSync(new URL("./public/version.json", import.meta.url), "utf8")) as {
    version: string;
  }
).version;

export default defineConfig({
  base: "./",
  plugins: [
    react(),
    tailwindcss(),
    {
      name: "manifest",
      generateBundle() {
        this.emitFile({
          type: "asset",
          fileName: "manifest.json",
          source: JSON.stringify(
            buildManifest({ version, e2e: process.env["E2E"] === "1" }),
            null,
            2,
          ),
        });
      },
    },
  ],
  build: {
    outDir: "dist",
    emptyOutDir: true,
    target: "chrome116",
    rollupOptions: {
      input: { sidepanel: "sidepanel.html", background: "src/background.ts" },
      // The manifest names the service worker, so its file name is fixed.
      output: {
        entryFileNames: (c) =>
          c.name === "background" ? "background.js" : "assets/[name]-[hash].js",
      },
    },
  },
  test: { exclude: ["e2e/**", "node_modules/**", "dist/**"] },
});
