import { defineConfig, devices } from "@playwright/test";

const baseURL = "http://localhost:3116";
if (!process.env.POINT_TEST_KEY) throw new Error("Run npm run test:points to start disposable PostgreSQL and PostgREST");

export default defineConfig({
  testDir: "./tests",
  testMatch: /(?:points|updown)(?:-browser)?\.spec\.ts/,
  workers: 1,
  timeout: 45_000,
  expect: { timeout: 10_000 },
  reporter: "list",
  use: { baseURL, ...devices["Desktop Chrome"], screenshot: "only-on-failure" },
  webServer: [{
    command: "node tests/support/points-gateway.mjs",
    url: "http://127.0.0.1:3118/health"
  }, {
    command: "npm run start -- --hostname 127.0.0.1 --port 3116",
    cwd: process.env.POINT_TEST_APP,
    url: baseURL + "/profile",
    env: {
      SUPABASE_URL: "http://127.0.0.1:3118", SUPABASE_SERVICE_ROLE_KEY: process.env.POINT_TEST_KEY,
      NEXTAUTH_SECRET: "local-points-test-only", NEXTAUTH_URL: baseURL,
      GOOGLE_CLIENT_ID: "local-points", GOOGLE_CLIENT_SECRET: "local-points", ADMIN_EMAIL: "admin@example.invalid",
      CHAT_TOKEN_SECRET: "", CHAT_WS_BASE_URL: "", CRON_SECRET: "local-cron-test-only"
    }
  }]
});
