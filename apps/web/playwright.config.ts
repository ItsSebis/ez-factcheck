import { defineConfig } from "@playwright/test";

const PORT = 8799;
export default defineConfig({
  testDir: "e2e",
  timeout: 60_000,
  retries: 0,
  use: { baseURL: `http://127.0.0.1:${PORT}`, locale: "en-US", acceptDownloads: true },
  webServer: {
    command: `pnpm --filter @ez-factcheck/web build && PORT=${PORT} pnpm --filter @ez-factcheck/api e2e-server`,
    url: `http://127.0.0.1:${PORT}/api/health`,
    reuseExistingServer: !process.env["CI"],
    timeout: 120_000,
    cwd: "../..",
  },
});
