import { defineConfig } from "@playwright/test";
const database = process.env.TEST_DATABASE_URL;
if (!database || !new URL(database).pathname.endsWith("_test"))
  throw new Error("TEST_DATABASE_URL must reference a disposable *_test database.");
export default defineConfig({
  testDir: "./tests/e2e",
  workers: 1,
  fullyParallel: false,
  timeout: 90000,
  use: {
    baseURL: "http://localhost:3000",
    headless: true,
    channel: process.env.CI ? undefined : "chrome",
    trace: "retain-on-failure",
  },
  webServer: [
    {
      command: "node scripts/mock-doku.mjs",
      port: 3099,
      reuseExistingServer: process.env.PW_REUSE_SERVER === "1",
    },
    {
      command: "node node_modules/next/dist/bin/next dev",
      url: "http://localhost:3000",
      timeout: 180000,
      reuseExistingServer: process.env.PW_REUSE_SERVER === "1",
      env: {
        DATABASE_URL: database,
        AUTH_SECRET: "e2e-only-secret-with-at-least-32-characters",
        NEXT_PUBLIC_APP_URL: "http://localhost:3000",
        BETTER_AUTH_URL: "http://localhost:3000",
        DOKU_CLIENT_ID: "e2e-client",
        DOKU_SECRET_KEY: "e2e-secret",
        E2E_TEST_MODE: "true",
        DOKU_TEST_ORIGIN: "http://127.0.0.1:3099",
        CRON_SECRET: "e2e-cron",
        NEXT_PUBLIC_MIXPANEL_TOKEN: "",
      },
    },
  ],
});
