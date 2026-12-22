import { defineConfig } from "@playwright/test";

// Runs the built app (pnpm build first) on one server with the in-memory store, so tests share one desk.
// E2E_PORT lets parts of the suite run side by side, each on its own server and desk.
const port = Number(process.env.E2E_PORT ?? 4173);

export default defineConfig({
  testDir: "e2e",
  timeout: 45_000,
  workers: 1,
  // The tests check what each person can do, not the motion: run with "reduce motion" on, so cards and pages are
  // still at once and clicks don't wait for them to settle (the motion itself switches off the same way for users).
  use: { baseURL: `http://localhost:${port}`, trace: "off", reducedMotion: "reduce", screenshot: "only-on-failure" },
  webServer: { command: `npx next start -p ${port}`, port, reuseExistingServer: true },
  projects: [{ name: "chromium", use: { browserName: "chromium" } }],
});
