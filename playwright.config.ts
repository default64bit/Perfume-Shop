import { defineConfig, devices } from "@playwright/test";

const externalBaseUrl = process.env.PLAYWRIGHT_BASE_URL;
// Firefox and WebKit run only the tests tagged `@cross-browser` (the product dialog's open/close, focus
// return and Back/Forward), and only when asked: `just e2e-cross-browser` installs them and sets this.
const crossBrowser = Boolean(process.env.CROSS_BROWSER);

export default defineConfig({
  testDir: "./tests/e2e",
  // The suites share one database (seeded catalog rows, one test phone number), so they run one at a time.
  fullyParallel: false,
  workers: 1,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [["github"], ["html", { open: "never" }]] : "list",
  timeout: 30_000,
  expect: { timeout: 5_000 },
  use: {
    baseURL: externalBaseUrl || "http://127.0.0.1:3000",
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
    ...devices["Desktop Chrome"],
  },
  projects: [
    { name: "chromium", use: { ...devices["Desktop Chrome"] } },
    ...(crossBrowser
      ? [
          { name: "firefox", use: { ...devices["Desktop Firefox"] }, grep: /@cross-browser/ },
          { name: "webkit", use: { ...devices["Desktop Safari"] }, grep: /@cross-browser/ },
        ]
      : []),
  ],
  webServer: externalBaseUrl
    ? undefined
    : {
        command: "corepack pnpm dev --host 127.0.0.1 --port 3000",
        url: "http://127.0.0.1:3000/api/health/live",
        // The sign-in flow is tested end to end with the mock SMS adapter (test mode fills the code).
        env: { NUXT_SMS_PROVIDER: "mock" },
        reuseExistingServer: !process.env.CI,
        timeout: 120_000,
      },
});
