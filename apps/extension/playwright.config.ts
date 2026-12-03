import { defineConfig } from "@playwright/test";

const PORT = 8798;
export default defineConfig({
  testDir: "e2e",
  timeout: 90_000,
  retries: 0,
  workers: 1,
  webServer: {
    // The test build of the extension (grants only the local fake server up front), the web app the fake server serves, and the server.
    command: `pnpm --filter @ez-factcheck/extension build:e2e && pnpm --filter @ez-factcheck/web build && PORT=${PORT} pnpm --filter @ez-factcheck/api e2e-server`,
    url: `http://127.0.0.1:${PORT}/api/health`,
    reuseExistingServer: !process.env["CI"],
    timeout: 180_000,
    cwd: "../..",
  },
});
