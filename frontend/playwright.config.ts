import { defineConfig, devices } from "@playwright/test";

const FRONTEND_PORT = 3700;
const API_PORT = 4700;

/**
 * The built frontend and the built API with PostgreSQL and Redis. GitHub, Gemini and the sandbox
 * are local servers: see backend/test/e2e/server.ts. Needs TEST_DATABASE_URL and TEST_REDIS_URL.
 */
export default defineConfig({
  testDir: "e2e",
  // The tests follow one pull request from the webhook to the published review.
  workers: 1,
  timeout: 60_000,
  expect: { timeout: 15_000 },
  forbidOnly: Boolean(process.env.CI),
  reporter: "list",
  use: { ...devices["Desktop Chrome"], baseURL: `http://localhost:${FRONTEND_PORT}`, trace: "retain-on-failure" },
  webServer: [
    {
      command: "npm run test:e2e-server",
      cwd: "../backend",
      url: `http://localhost:${API_PORT}/api/health`,
      timeout: 180_000,
      gracefulShutdown: { signal: "SIGTERM", timeout: 10_000 },
    },
    {
      command: `npm run build && npm run start -- --port ${FRONTEND_PORT}`,
      url: `http://localhost:${FRONTEND_PORT}/login`,
      env: { API_URL: `http://localhost:${API_PORT}` },
      timeout: 180_000,
    },
  ],
});
