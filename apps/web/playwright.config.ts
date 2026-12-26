import { defineConfig, devices } from "@playwright/test";

/** Runs against a live stack (`docker compose -f compose.yaml -f compose.e2e.yaml up`). The online version has its own. */
export default defineConfig({
  testDir: "./e2e",
  testIgnore: "online.spec.ts",
  // Finding the teeth without a graphics card can take a CI machine more than 20 seconds.
  timeout: process.env.CI ? 180_000 : 90_000,
  expect: { timeout: process.env.CI ? 60_000 : 20_000 },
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
