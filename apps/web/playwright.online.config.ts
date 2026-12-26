import { defineConfig } from "@playwright/test";
import base from "./playwright.config";

const url = "http://localhost:4173";

/** The online version: a finished build that was told of no server, with the headers that Vercel gives it. */
export default defineConfig({
  ...base,
  testIgnore: [],
  testMatch: ["online.spec.ts", "try-on.spec.ts"],
  fullyParallel: true, // every test has a browser of its own, and that is where everything is kept
  // Finding the teeth without a graphics card takes a CI machine most of a minute, and longer if two do it at once.
  workers: process.env.CI ? 1 : 2,
  timeout: 180_000,
  expect: { timeout: 60_000 },
  use: { ...base.use, baseURL: url },
  webServer: { command: "pnpm build && pnpm preview --port 4173 --strictPort", url, env: { VITE_API_URL: "" }, timeout: 120_000 },
});
