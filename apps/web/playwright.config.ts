import { defineConfig } from "@playwright/test";

// Runs the built app (pnpm build first) on one server with the in-memory store, so tests share one desk.
export default defineConfig({
  testDir: "e2e",
  timeout: 45_000,
  workers: 1,
  // The tests check what each person can do, not the motion: run with "reduce motion" on, so cards and pages are
  // still at once and clicks don't wait for them to settle (the motion itself switches off the same way for users).
  use: { baseURL: "http://localhost:4173", trace: "off", reducedMotion: "reduce", screenshot: "only-on-failure" },
  webServer: { command: "npx next start -p 4173", port: 4173, reuseExistingServer: true },
  projects: [{ name: "chromium", use: { browserName: "chromium" } }],
});
