import fs from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"
import type { Page, TestInfo } from "@playwright/test"

export type StepStatus = "PASS" | "FAIL" | "BLOCKED"
export interface StepResult {
  step: string
  role: string
  expected: string
  actual: string
  status: StepStatus
  screenshot: string
  durationMs: number
  error?: string
}

export interface AuditLog {
  journey: string
  startedAt: string
  endedAt?: string
  steps: StepResult[]
  consoleErrors: string[]
  pageErrors: string[]
  failedRequests: string[]
  httpErrors: string[]
  slowRequests: Array<{ url: string; durationMs: number; status: number }>
  largeResponses: Array<{ url: string; bytes: number }>
  pages: string[]
  dataCreated: string[]
  notes: string[]
}

const here = path.dirname(fileURLToPath(import.meta.url))
export const artifactsRoot = path.resolve(here, "artifacts")

export function newAuditLog(journey: string): AuditLog {
  const dir = path.join(artifactsRoot, journey)
  fs.mkdirSync(dir, { recursive: true })
  return {
    journey,
    startedAt: new Date().toISOString(),
    steps: [],
    consoleErrors: [],
    pageErrors: [],
    failedRequests: [],
    httpErrors: [],
    slowRequests: [],
    largeResponses: [],
    pages: [],
    dataCreated: [],
    notes: [],
  }
}

export function observePage(page: Page, log: AuditLog) {
  const started = new Map<string, number>()
  page.on("console", (message) => {
    if (message.type() === "error") log.consoleErrors.push(message.text())
  })
  page.on("pageerror", (error) => log.pageErrors.push(error.message))
  page.on("request", (request) => started.set(request.url(), Date.now()))
  page.on("requestfailed", (request) => {
    log.failedRequests.push(`${request.method()} ${request.url()} :: ${request.failure()?.errorText ?? "request failed"}`)
  })
  page.on("response", async (response) => {
    const url = response.url()
    const durationMs = Date.now() - (started.get(url) ?? Date.now())
    if (response.status() >= 400) log.httpErrors.push(`${response.status()} ${url}`)
    if (durationMs > 3_000) log.slowRequests.push({ url, durationMs, status: response.status() })
    const contentLength = Number(response.headers()["content-length"] ?? 0)
    if (contentLength > 1_000_000) log.largeResponses.push({ url, bytes: contentLength })
  })
  page.on("framenavigated", (frame) => {
    if (frame === page.mainFrame()) log.pages.push(frame.url())
  })
}

export async function step(
  page: Page,
  testInfo: TestInfo,
  log: AuditLog,
  index: number,
  role: string,
  title: string,
  expected: string,
  action: () => Promise<string | void>,
  blockedReason?: string,
) {
  page.setDefaultTimeout(12_000)
  page.setDefaultNavigationTimeout(15_000)
  const slug = title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 60)
  const screenshot = path.join(artifactsRoot, log.journey, `step-${String(index).padStart(2, "0")}-${slug}.png`)
  const start = Date.now()
  console.log(`[${log.journey}] ${String(index).padStart(2, "0")} ${title}`)
  let actionTimer: ReturnType<typeof setTimeout> | undefined
  let timedOut = false
  let actual = ""
  let status: StepStatus = "PASS"
  let error: string | undefined

  if (blockedReason) {
    status = "BLOCKED"
    actual = blockedReason
  } else {
    try {
      actual = (await Promise.race([
        action(),
        new Promise<never>((_, reject) => {
          actionTimer = setTimeout(() => reject(new Error("Step action timed out after 35 seconds.")), 35_000)
        }),
      ])) ?? "Action completed; inspect screenshot and telemetry."
    } catch (caught) {
      error = caught instanceof Error ? caught.message : String(caught)
      const blocked = error.startsWith("BLOCKED:")
      status = blocked ? "BLOCKED" : "FAIL"
      actual = blocked ? error.slice("BLOCKED:".length).trim() : `Action failed: ${error}`
      if (error.includes("Step action timed out")) {
        timedOut = true
      }
    } finally {
      if (actionTimer) clearTimeout(actionTimer)
    }
  }

  try {
    await page.screenshot({ path: screenshot, fullPage: true, animations: "disabled", timeout: 15_000 })
  } catch (caught) {
    const screenshotError = caught instanceof Error ? caught.message : String(caught)
    error = error ? `${error}; screenshot: ${screenshotError}` : `Screenshot failed: ${screenshotError}`
    if (status === "PASS") status = "FAIL"
    actual += ` Screenshot capture failed: ${screenshotError}`
  }
  if (timedOut) {
    const closing = page.close().catch(() => undefined)
    await Promise.race([closing, new Promise<void>((resolve) => setTimeout(resolve, 2_000))])
  }

  log.steps.push({
    step: `${String(index).padStart(2, "0")}. ${title}`,
    role,
    expected,
    actual,
    status,
    screenshot: path.relative(artifactsRoot, screenshot).replaceAll("\\", "/"),
    durationMs: Date.now() - start,
    ...(error ? { error } : {}),
  })
  await testInfo.attach(`step-${String(index).padStart(2, "0")}-${slug}`, {
    path: screenshot,
    contentType: "image/png",
  }).catch(() => undefined)
}

export async function saveLog(log: AuditLog) {
  log.endedAt = new Date().toISOString()
  const file = path.join(artifactsRoot, log.journey, "run.json")
  await fs.promises.writeFile(file, JSON.stringify(log, null, 2), "utf8")
}

export const documentedCredentials: Record<string, { email: string; password: string }> = {
  Admin: { email: "admin@careplus.local", password: "Admin@12345" },
  Receptionist: { email: "reception@careplus.local", password: "Staff@12345" },
  Doctor: { email: "dr.ahmed@careplus.local", password: "Doctor@12345" },
  Nurse: { email: "nurse@careplus.local", password: "Staff@12345" },
  "Lab Technician": { email: "labtech@careplus.local", password: "Staff@12345" },
  Pharmacist: { email: "pharmacist@careplus.local", password: "Staff@12345" },
}

export async function loginThroughUi(page: Page, role: string) {
  const credentials = documentedCredentials[role]
  if (!credentials) throw new Error(`No credentials for ${role} are documented in README.md or START_HERE.md.`)
  await page.goto("/dashboard/login")
  await page.locator("#email").fill(credentials.email)
  await page.locator("#password").fill(credentials.password)
  await page.getByRole("button", { name: /sign in to dashboard/i }).click()
  await page.waitForURL((url) => !url.pathname.endsWith("/dashboard/login"), { timeout: 8_000 })
  await page.waitForLoadState("domcontentloaded")
}

export async function logoutThroughUi(page: Page) {
  const profileButton = page.locator("header button").last()
  if (await profileButton.isVisible().catch(() => false)) {
    try {
      await profileButton.click({ timeout: 2_000 })
      const logout = page.getByRole("button", { name: /log out/i }).first()
      await logout.waitFor({ state: "visible", timeout: 2_000 })
      await logout.click({ timeout: 2_000 })
      await page.waitForURL(/\/dashboard\/login(?:$|[?#])/, { timeout: 4_000, waitUntil: "domcontentloaded" })
    } catch {
      await page.goto("/dashboard/login", { waitUntil: "domcontentloaded", timeout: 5_000 })
    }
  }
  if (!page.url().includes("/dashboard/login")) {
    await page.goto("/dashboard/login", { waitUntil: "domcontentloaded", timeout: 5_000 })
  }
}

export async function openSidebarItem(page: Page, label: RegExp) {
  const item = page.getByRole("link", { name: label }).first()
  if (await item.isVisible().catch(() => false)) {
    await item.click()
    await page.waitForLoadState("domcontentloaded")
    return `Opened visible sidebar item "${await item.innerText()}".`
  }
  throw new Error(`No visible sidebar link matched ${label}.`)
}

export async function visitUiRoute(page: Page, route: string) {
  await page.goto(route)
  await page.waitForLoadState("domcontentloaded")
  await page.waitForTimeout(350)
  const title = await page.title()
  const body = await page.locator("body").innerText({ timeout: 5_000 }).catch(() => "")
  if (/something went wrong|unexpected error|internal server error/i.test(body)) {
    throw new Error(`Error UI rendered at ${route}: ${body.slice(0, 240)}`)
  }
  return `${route}; title="${title}"; visible text: ${body.replace(/\s+/g, " ").slice(0, 300)}`
}

export async function tryClick(page: Page, matcher: RegExp) {
  const target = page.getByRole("button", { name: matcher }).first()
  if (await target.isVisible().catch(() => false)) {
    await target.click()
    await page.waitForTimeout(250)
    return `Clicked "${(await target.innerText().catch(() => "")) || matcher}".`
  }
  const link = page.getByRole("link", { name: matcher }).first()
  if (await link.isVisible().catch(() => false)) {
    await link.click()
    await page.waitForTimeout(250)
    return `Opened "${(await link.innerText().catch(() => "")) || matcher}".`
  }
  throw new Error(`No visible button or link matched ${matcher}.`)
}
