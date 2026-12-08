import { defineConfig, devices } from "@playwright/test";

// Local run: Microsoft Edge only (the only browser installed on the dev machine; nothing is downloaded).
// CI: the bundled chromium, firefox and webkit are added (installed there with `playwright install`).
// Run `pnpm build` first; the suite drives `vite preview` on the reserved port 4180 (never 5173).
const PORT = 4180;
const ci = !!process.env.CI;
// PLAYWRIGHT_BASE_URL points the suite at an already running server (e.g. `wrangler dev --local --port 8788`);
// the vite preview server is then not started.
const externalBase = process.env.PLAYWRIGHT_BASE_URL?.trim() || undefined;

export default defineConfig({
  testDir: "e2e",
  testMatch: "**/*.spec.ts",
  fullyParallel: true,
  retries: ci ? 2 : 0,
  workers: ci ? 2 : undefined,
  reporter: ci ? [["github"], ["list"], ["html", { open: "never" }]] : [["list"]],
  timeout: 60_000,
  expect: { timeout: 20_000 },
  outputDir: "test-results/playwright",
  use: {
    baseURL: externalBase ?? `http://localhost:${PORT}`,
    acceptDownloads: true,
    trace: "retain-on-failure",
  },
  webServer: externalBase
    ? undefined
    : {
        command: `pnpm exec vite preview --port ${PORT} --strictPort`,
        url: `http://localhost:${PORT}`,
        reuseExistingServer: true,
        timeout: 60_000,
      },
  projects: [
    // Edge is installed on the owner's Windows machine only; CI runners use the bundled browsers below.
    ...(ci
      ? []
      : [
          { name: "edge", use: { ...devices["Desktop Chrome"], channel: "msedge", viewport: { width: 1440, height: 900 } } },
          { name: "edge-mobile", use: { ...devices["Desktop Chrome"], channel: "msedge", viewport: { width: 375, height: 812 }, hasTouch: true } },
        ]),
    ...(ci
      ? [
          { name: "chromium", use: { ...devices["Desktop Chrome"], viewport: { width: 1440, height: 900 } } },
          { name: "firefox", use: { ...devices["Desktop Firefox"], viewport: { width: 1440, height: 900 } } },
          { name: "webkit", use: { ...devices["Desktop Safari"], viewport: { width: 1440, height: 900 } } },
        ]
      : []),
  ],
});
