import { defineConfig, devices } from "@playwright/test";

const WEB_PORT = Number(process.env.E2E_WEB_PORT ?? 3100);
const MOCK_API_PORT = Number(process.env.E2E_MOCK_API_PORT ?? 4010);

// The mock API holds shared in-memory state, so specs must run one at a time.
export default defineConfig({
  testDir: "e2e",
  testMatch: "**/*.e2e.ts",
  globalSetup: "./e2e/global-setup.ts",
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: [["list"]],
  timeout: 60_000,
  expect: { timeout: 10_000 },
  use: {
    baseURL: `http://localhost:${WEB_PORT}`,
    trace: "retain-on-failure",
    screenshot: "only-on-failure"
  },
  // Uses the locally installed Google Chrome, so no browser download is needed.
  // Set E2E_BROWSER_CHANNEL="" to use Playwright's bundled Chromium instead.
  projects: [
    {
      name: "chrome",
      use: {
        ...devices["Desktop Chrome"],
        channel: process.env.E2E_BROWSER_CHANNEL ?? "chrome"
      }
    }
  ],
  webServer: [
    {
      command: "node e2e/mock-api/server.mjs",
      url: `http://127.0.0.1:${MOCK_API_PORT}/__test/state`,
      reuseExistingServer: !process.env.CI,
      env: { E2E_MOCK_API_PORT: String(MOCK_API_PORT) }
    },
    {
      command: `pnpm exec next dev -p ${WEB_PORT}`,
      url: `http://localhost:${WEB_PORT}/login`,
      reuseExistingServer: !process.env.CI,
      timeout: 180_000,
      env: {
        INTERNAL_API_URL: `http://127.0.0.1:${MOCK_API_PORT}`,
        NEXT_TELEMETRY_DISABLED: "1"
      }
    }
  ]
});
