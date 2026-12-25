import { defineConfig, devices } from "@playwright/test";

/** Runs against a live stack (`docker compose -f compose.yaml -f compose.e2e.yaml up`). The online version has its own. */
export default defineConfig({
  testDir: "./e2e",
  testIgnore: "online.spec.ts",
  timeout: 90_000,
  expect: { timeout: 20_000 },
  fullyParallel: false,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [["github"], ["html", { open: "never" }]] : "list",
  use: {
    baseURL: process.env.E2E_BASE_URL ?? "http://localhost:5173",
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
});
