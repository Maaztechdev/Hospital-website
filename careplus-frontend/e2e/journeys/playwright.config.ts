import { defineConfig, devices } from "@playwright/test"
import { createRequire } from "node:module"
import path from "path"
import { fileURLToPath } from "url"

const here = path.dirname(fileURLToPath(import.meta.url))
const backend = path.resolve(here, "../../../careplus-backend")

const require = createRequire(path.join(backend, "package.json"))
const dotenv = require("dotenv") as { config: (options: { path: string; quiet?: boolean }) => void }
dotenv.config({ path: path.join(backend, ".env.test"), quiet: true })

const dbName = new URL(process.env.DATABASE_URL ?? "").pathname.slice(1)
if (!dbName.endsWith("_test")) {
  throw new Error(`Journey audit safety guard: expected a *_test database, got "${dbName || "(unset)"}".`)
}

const backendPort = Number(process.env.E2E_BACKEND_PORT ?? 4000)
const frontendPort = Number(process.env.E2E_FRONTEND_PORT ?? 5173)
const baseURL = `http://127.0.0.1:${frontendPort}`
const apiURL = `http://127.0.0.1:${backendPort}/api/v1`

export default defineConfig({
  testDir: ".",
  testMatch: "journey-*.spec.ts",
  outputDir: "./artifacts/test-results",
  fullyParallel: false,
  workers: 1,
  timeout: 20 * 60 * 1000,
  expect: { timeout: 8_000 },
  reporter: [["list"], ["json", { outputFile: "./artifacts/playwright-report.json" }]],
  use: {
    baseURL,
    trace: "on",
    video: "on",
    screenshot: "on",
    ...devices["Desktop Chrome"],
  },
  webServer: [
    {
      command: `node "${path.join(backend, "node_modules/tsx/dist/cli.mjs")}" --tsconfig "${path.join(backend, "tsconfig.json")}" "${path.join(backend, "src/server.ts")}"`,
      cwd: here,
      url: `http://127.0.0.1:${backendPort}/health`,
      reuseExistingServer: !process.env.CI,
      timeout: 120_000,
      env: {
        ...process.env,
        DOTENV_CONFIG_PATH: path.join(here, "dotenv-disabled"),
        NODE_ENV: "test",
        PORT: String(backendPort),
        DATABASE_URL: process.env.DATABASE_URL,
        REDIS_URL: process.env.REDIS_URL,
        JWT_ACCESS_SECRET: process.env.JWT_ACCESS_SECRET,
        JWT_REFRESH_SECRET: process.env.JWT_REFRESH_SECRET,
        PASSWORD_RESET_SECRET: process.env.PASSWORD_RESET_SECRET,
        FRONTEND_URL: baseURL,
        LOGIN_RATE_LIMIT_MAX: "1000",
        LOGIN_RATE_LIMIT_IP_MAX: "1000",
      },
    },
    {
      command: `npm run dev -- --config e2e/journeys/vite.config.ts --host 127.0.0.1 --port ${frontendPort} --strictPort`,
      cwd: path.resolve(here, "../.."),
      url: baseURL,
      reuseExistingServer: !process.env.CI,
      timeout: 120_000,
      env: { ...process.env, VITE_API_URL: apiURL },
    },
  ],
})
