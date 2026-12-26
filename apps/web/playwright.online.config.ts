import { defineConfig, devices } from "@playwright/test";
import base from "./playwright.config";

const url = "http://localhost:4173";

/**
 * The online version: a finished build that was told of no server, with the headers that Vercel gives it. In Chrome, in the
 * engine of Safari, and at the size of a phone. That's not a real Safari: nothing here can test a phone's own camera.
 */
export default defineConfig({
  ...base,
  testIgnore: [],
  testMatch: ["online.spec.ts", "try-on.spec.ts"],
  fullyParallel: true, // every test has a browser of its own, and that is where everything is kept
  workers: process.env.CI ? 1 : 2, // two at once take turns at the processor, and both get slow
  use: { ...base.use, baseURL: url },
  projects: [
    { name: "chrome", use: devices["Desktop Chrome"] },
    { name: "safari", use: devices["Desktop Safari"] },
    { name: "iphone", use: devices["iPhone 15"] },
  ],
  webServer: { command: "pnpm build && pnpm preview --port 4173 --strictPort", url, env: { VITE_API_URL: "" }, timeout: 120_000 },
});
