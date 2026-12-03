import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

export default defineConfig({
  plugins: [react(), tailwindcss()],
  // Browser tests live in e2e/ and run with Playwright (pnpm e2e), not vitest.
  test: { exclude: ["e2e/**", "node_modules/**", "dist/**"] },
  server: { port: 5173, proxy: { "/api": "http://localhost:8788" } },
});
