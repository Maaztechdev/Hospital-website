import { defineConfig, devices } from "@playwright/test"
import dotenv from "dotenv"
import path from "path"

// Load backend .env.test first, then optional .env.e2e
const backendEnvTestPath = path.resolve(__dirname, "../careplus-backend/.env.test")
dotenv.config({ path: backendEnvTestPath })

const e2eEnvPath = path.resolve(__dirname, ".env.e2e")
dotenv.config({ path: e2eEnvPath })

// Dedicated ports for E2E
const backendPort = process.env.E2E_BACKEND_PORT ? parseInt(process.env.E2E_BACKEND_PORT, 10) : 4100
const frontendPort = process.env.E2E_FRONTEND_PORT ? parseInt(process.env.E2E_FRONTEND_PORT, 10) : 5180
const baseURL = process.env.PLAYWRIGHT_BASE_URL ?? `http://127.0.0.1:${frontendPort}`
const apiURL = process.env.PLAYWRIGHT_API_URL ?? `http://127.0.0.1:${backendPort}/api/v1`

// Ensure environment variables are populated for fixtures and test-helpers
process.env.PLAYWRIGHT_BASE_URL = baseURL
process.env.PLAYWRIGHT_API_URL = apiURL

// Hard assertion: database MUST end with _test
const databaseUrl = process.env.DATABASE_URL ?? "postgresql://careplus:carepluspass123@localhost:5432/careplus_test?schema=public"
const dbMatch = databaseUrl.match(/\/([^/?]+)(\?|$)/)
const dbName = dbMatch ? dbMatch[1] : ""
if (!dbName || !dbName.endsWith("_test")) {
  throw new Error(`CRITICAL E2E HARNESS SAFETY ABORT: Database "${dbName}" does not end with "_test"!`)
}

export default defineConfig({
  testDir: "./tests/e2e",
  fullyParallel: false,
  workers: 1,
  use: {
    baseURL,
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  webServer: [
    {
      command: "npx tsx src/server.ts",
      cwd: "../careplus-backend",
      url: `http://127.0.0.1:${backendPort}/health`,
      reuseExistingServer: !process.env.CI,
      timeout: 120_000,
      env: {
        NODE_ENV: "test",
        PORT: String(backendPort),
        LOGIN_RATE_LIMIT_MAX: "1000",
        DATABASE_URL: databaseUrl,
        REDIS_URL: process.env.REDIS_URL ?? "redis://localhost:6379",
        JWT_ACCESS_SECRET: process.env.JWT_ACCESS_SECRET ?? "test_access_secret_min_32_characters_long",
        JWT_REFRESH_SECRET: process.env.JWT_REFRESH_SECRET ?? "test_refresh_secret_min_32_characters_long",
        PASSWORD_RESET_SECRET: process.env.PASSWORD_RESET_SECRET ?? "test_reset_secret_min_32_characters_long",
        FRONTEND_URL: baseURL,
      },
    },
    {
      command: `npx vite --host 127.0.0.1 --port ${frontendPort} --strictPort`,
      cwd: ".",
      url: `http://127.0.0.1:${frontendPort}`,
      reuseExistingServer: !process.env.CI,
      timeout: 120_000,
      env: {
        VITE_API_URL: apiURL,
      },
    },
  ],
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
})