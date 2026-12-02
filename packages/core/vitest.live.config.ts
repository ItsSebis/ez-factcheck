import { defineConfig } from "vitest/config";

// Live smoke tests: real network calls with the developer keys from the repo-root .env.
// Run with `pnpm --filter @ez-factcheck/core test:live`. Never part of CI or `pnpm test`.
try {
  process.loadEnvFile(new URL("../../.env", import.meta.url));
} catch {
  // No .env: the live tests skip themselves.
}

export default defineConfig({
  test: {
    include: ["src/**/*.live-test.ts"],
    testTimeout: 120_000,
    fileParallelism: false,
    silent: false,
  },
});
