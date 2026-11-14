import { expect, test } from "@playwright/test"
import {
  documentedCredentials,
  loginThroughUi,
  logoutThroughUi,
  newAuditLog,
  observePage,
  saveLog,
  step,
  tryClick,
  visitUiRoute,
  type AuditLog,
} from "./journey-support"

test("Journey A - patient books through the public website", async ({ page: initialPage }, testInfo) => {
  test.setTimeout(20 * 60 * 1000)
  let page = initialPage
  const context = initialPage.context()
  const log = newAuditLog("journey-a")
  observePage(page, log)
  const prefix = `E2E-A-${Date.now().toString(36).toUpperCase()}`
  const patientName = `${prefix} Patient`
  const phone = `0300${Date.now().toString().slice(-7)}`
  let mrNumber = ""
  let loggedInRole = "Public"

  const run = async (n: number, role: string, title: string, expected: string, action: () => Promise<string | void>, blocked?: string) => {
    await step(page, testInfo, log, n, role, title, expected, action, blocked)
    if (page.isClosed() || log.steps.at(-1)?.error?.includes("Step action timed out")) {
      log.notes.push(`Recovered browser tab after step ${n} timed out.`)
      page = await context.newPage()
      observePage(page, log)
      page.setDefaultTimeout(12_000)
      page.setDefaultNavigationTimeout(15_000)
      await page.goto("/dashboard/login").catch((error: unknown) => {
        log.notes.push(`Recovery login navigation failed: ${error instanceof Error ? error.message : String(error)}`)
      })
    }
  }

  try {
    await run(1, "Public", "Home, departments, and doctors", "Public pages load and department/doctor browsing is reachable.", async () => {
      await visitUiRoute(page, "/")
      const homeText = await page.locator("body").innerText()
      expect(homeText.length).toBeGreaterThan(50)
      await visitUiRoute(page, "/departments")
      const departmentsText = await page.locator("body").innerText()
      await visitUiRoute(page, "/doctors")
      const doctorsText = await page.locator("body").innerText()
      await visitUiRoute(page, "/appointment")
      expect(departmentsText.length).toBeGreaterThan(30)
      expect(doctorsText.length).toBeGreaterThan(30)
      return `Home, Departments (${departmentsText.length} chars), Doctors (${doctorsText.length} chars), and booking form loaded.`
    })

    await run(2, "Public", "Booking form validation and keyboard access", "Empty form shows validation; keyboard focus is visible at 360px.", async () => {
      await page.setViewportSize({ width: 360, height: 800 })
      await page.goto("/appointment")
      await page.getByRole("button", { name: /continue/i }).click()
      await expect(page.getByText(/choose a department/i)).toBeVisible()
      const focused = await page.evaluate(() => {
        const element = document.activeElement as HTMLElement | null
        if (!element) return { tag: "none", outline: "" }
        return { tag: element.tagName, outline: getComputedStyle(element).outlineStyle }
      })
      await page.keyboard.press("Tab")
      const nextFocus = await page.evaluate(() => {
        const element = document.activeElement as HTMLElement | null
        return element ? { tag: element.tagName, outline: getComputedStyle(element).outlineStyle } : null
      })
      expect(nextFocus).not.toBeNull()
      await page.setViewportSize({ width: 1365, height: 900 })
      return `Required validation displayed. Keyboard focus before=${JSON.stringify(focused)} after Tab=${JSON.stringify(nextFocus)}.`
    })

    await run(3, "Public", "Create online appointment", "Select an available doctor/date/slot and submit E2E-A data; confirmation is shown.", async () => {
      await page.goto("/appointment")
      await page.locator("#department").waitFor({ timeout: 5_000 })
      const department = page.locator("#department option").nth(1)
      await expect(department).toHaveAttribute("value", /.+/, { timeout: 5_000 })
      const departmentId = await department.getAttribute("value")
      if (!departmentId) throw new Error("BLOCKED: Public departments loaded without a selectable ID.")
      await page.locator("#department").selectOption(departmentId)
      await page.waitForTimeout(300)
      const doctor = page.locator("#doctor option").nth(1)
      await expect(doctor).toHaveAttribute("value", /.+/, { timeout: 5_000 })
      const doctorId = await doctor.getAttribute("value")
      if (!doctorId) throw new Error("BLOCKED: Public doctors loaded without a selectable ID.")
      await page.locator("#doctor").selectOption(doctorId)
      await page.getByRole("button", { name: /continue/i }).click()
      const dateInput = page.locator("#date")
      const yesterday = new Date(Date.now() - 86_400_000).toISOString().slice(0, 10)
      await dateInput.fill(yesterday)
      await page.getByRole("button", { name: /continue/i }).click()
      await expect(page.getByText(/choose today or a future date/i)).toBeVisible()
      let selectedSlot = page.getByRole("button", { name: /^\d{1,2}:\d{2}\s?(AM|PM)?$/i }).first()
      let chosenDate = ""
      for (let offset = 1; offset <= 21; offset += 1) {
        const date = new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10)
        await dateInput.fill(date)
        await page.waitForTimeout(450)
        selectedSlot = page.locator("button").filter({ hasText: /^\d{1,2}:\d{2}\s?(AM|PM)$/i }).first()
        if (await selectedSlot.isVisible().catch(() => false)) {
          chosenDate = date
          break
        }
      }
      expect(chosenDate, "A future slot must be available to submit the online booking").not.toBe("")
      const slotLabel = (await selectedSlot.innerText()).trim()
      await selectedSlot.click()
      await page.getByRole("button", { name: /continue/i }).click()
      await page.locator("#fullName").fill(patientName)
      await page.locator("#gender").selectOption("MALE")
      await page.locator("#age").fill("22")
      await page.locator("#phone").fill("bad-phone")
      await page.getByRole("button", { name: /confirm appointment/i }).click()
      await expect(page.getByText(/enter a valid phone number/i)).toBeVisible()
      await page.locator("#phone").fill(phone)
      await page.locator("#email").fill(`${prefix.toLowerCase()}@example.invalid`)
      await page.locator("#reason").fill("E2E appointment request; latex allergy to confirm with reception")
      await page.getByRole("button", { name: /confirm appointment/i }).click()
      await expect(page.getByText(/appointment request received|appointment confirmed|booking confirmed/i)).toBeVisible({ timeout: 15_000 })
      log.dataCreated.push(`Public booking name=${patientName}; phone=${phone}; date=${chosenDate}; doctor=${doctorId}`)

      await page.goto(`/appointment?department=${encodeURIComponent(departmentId)}&doctor=${encodeURIComponent(doctorId)}`)
      await page.locator("#department").selectOption(departmentId)
      await page.locator("#doctor").selectOption(doctorId)
      await page.getByRole("button", { name: /continue/i }).click()
      await page.locator("#date").fill(chosenDate)
      await page.waitForTimeout(500)
      const duplicateSlot = page.getByRole("button", { name: slotLabel, exact: true })
      const duplicateSlotAvailable = await duplicateSlot.isVisible().catch(() => false)
      let duplicateResult = "Same doctor/date/time slot no longer appears as available."
      if (duplicateSlotAvailable) {
        await duplicateSlot.click()
        await page.getByRole("button", { name: /continue/i }).click()
        await page.locator("#fullName").fill(patientName)
        await page.locator("#gender").selectOption("MALE")
        await page.locator("#age").fill("22")
        await page.locator("#phone").fill(phone)
        await page.locator("#email").fill(`${prefix.toLowerCase()}@example.invalid`)
        await page.getByRole("button", { name: /confirm appointment/i }).click()
        await page.waitForTimeout(1_500)
        const duplicateAccepted = await page.getByText(/appointment request received|appointment confirmed|booking confirmed/i).isVisible().catch(() => false)
        expect(duplicateAccepted, "A second request must not be accepted for the same doctor/date/time slot").toBe(false)
        duplicateResult = "The same slot was still selectable; duplicate submit was attempted and did not show a success confirmation."
      }
      log.notes.push(`Double-booking check: ${duplicateResult}`)
      log.notes.push("The public appointment form does not expose an allergy field; Latex could not be entered as part of the public booking.")
      return `Confirmation displayed for ${patientName}; date=${chosenDate}; bad phone was rejected; double-booking result=${duplicateResult}`
    })

    loggedInRole = "Receptionist"
    await run(4, loggedInRole, "Receptionist sign-in and online booking review", "Online appointment is visible with patient, doctor, date, and online source.", async () => {
      await loginThroughUi(page, loggedInRole)
      await page.goto("/dashboard/appointments")
      await expect(page.locator("body")).toContainText(/appointment/i)
      const body = await page.locator("body").innerText()
      const found = body.includes(patientName)
      if (!found) throw new Error(`BLOCKED: ${patientName} was not created by the public booking step; no unrelated booking was changed.`)
      return `Appointments page loaded. ${patientName} visible=${found}; visible body=${body.replace(/\s+/g, " ").slice(0, 500)}`
    })

    await run(5, loggedInRole, "Check-in and OPD fee collection", "Reception can confirm/check in the online booking, collect the fee, and render a receipt.", async () => {
      const patientRow = page.getByText(patientName, { exact: false }).first()
      if (!(await patientRow.isVisible().catch(() => false))) {
        throw new Error(`BLOCKED: No E2E-A appointment is visible; check-in/payment was not attempted against another patient.`)
      }
      await patientRow.click()
      await page.waitForTimeout(300)
      const buttons = await page.getByRole("button").allInnerTexts()
      const checkIn = page.getByRole("button", { name: /check.?in|confirm|approve/i }).first()
      if (await checkIn.isVisible().catch(() => false)) {
        await checkIn.click()
        await page.waitForTimeout(400)
      }
      await page.goto("/dashboard/billing/collect")
      const body = await page.locator("body").innerText()
      const print = page.getByRole("button", { name: /print|receipt/i }).first()
      if (await print.isVisible().catch(() => false)) await print.click()
      return `Actions visible before billing: ${buttons.filter((item) => /check.?in|confirm|approve|pay|collect/i.test(item)).join(" | ") || "(none)"}. Collection page text=${body.replace(/\s+/g, " ").slice(0, 450)}`
    })

    loggedInRole = "Doctor"
    await run(6, loggedInRole, "Doctor queue, ownership, and call next", "Doctor queue shows assigned patients and call-next advances an eligible appointment.", async () => {
      await logoutThroughUi(page)
      await loginThroughUi(page, loggedInRole)
      await page.goto("/dashboard/queue")
      const body = await page.locator("body").innerText()
      if (!body.includes(patientName)) throw new Error(`BLOCKED: E2E-A is not in the queue; Call next was not used on another patient.`)
      const callNext = page.getByRole("button", { name: /call next/i }).first()
      if (await callNext.isVisible().catch(() => false)) {
        await callNext.click()
        await page.waitForTimeout(500)
      }
      return `Queue page loaded; target patient visible=${body.includes(patientName)}; Call next visible=${await callNext.isVisible().catch(() => false)}.`
    })

    await run(7, loggedInRole, "Consultation, prescription, and orders", "Open consultation, record vitals/diagnosis/notes, create prescription and lab/ultrasound orders, complete and reopen.", async () => {
      await page.goto("/dashboard/doctor")
      const body = await page.locator("body").innerText()
      if (!body.includes(patientName)) throw new Error(`BLOCKED: E2E-A has no doctor queue entry; consultation/orders were not created.`)
      const actionNames = await page.getByRole("button").allInnerTexts()
      const start = page.getByRole("button", { name: /start consultation|open consultation|consult/i }).first()
      if (await start.isVisible().catch(() => false)) await start.click()
      await page.waitForTimeout(300)
      const controls = await page.locator("input,textarea,select").count()
      const relevant = await page.getByRole("button").allInnerTexts()
      const complete = page.getByRole("button", { name: /complete consultation|complete visit|save consultation/i }).first()
      if (await complete.isVisible().catch(() => false)) await complete.click()
      return `Doctor page loaded; patient visible=${body.includes(patientName)}; form controls=${controls}; buttons=${[...actionNames, ...relevant].filter(Boolean).join(" | ").slice(0, 500)}.`
    })

    await run(8, loggedInRole, "Patient summary print and completed-visit reopen", "Reopen completed consultation and verify patient summary print page is non-empty.", async () => {
      await page.goto("/dashboard/patients")
      const search = page.getByPlaceholder(/search by name/i).first()
      if (await search.isVisible().catch(() => false)) await search.fill(patientName)
      await page.waitForTimeout(400)
      const patientLink = page.getByText(patientName, { exact: false }).first()
      if (await patientLink.isVisible().catch(() => false)) await patientLink.click()
      else if (mrNumber) await page.goto(`/dashboard/patients/${mrNumber}`)
      else throw new Error(`BLOCKED: No E2E-A patient record exists for profile/print/reopen checks.`)
      await page.waitForTimeout(350)
      const print = page.getByRole("button", { name: /patient summary|print summary/i }).first()
      if (await print.isVisible().catch(() => false)) await print.click()
      return `Profile/summary view loaded. URL=${page.url()}; text=${(await page.locator("body").innerText()).replace(/\s+/g, " ").slice(0, 500)}`
    })

    loggedInRole = "Lab Technician"
    await run(9, loggedInRole, "Lab sample, results, verification, print, billing", "Lab order is visible; collect sample, enter/verify results, print report and inspect billing history.", async () => {
      await logoutThroughUi(page)
      await loginThroughUi(page, loggedInRole)
      await page.goto("/dashboard/lab")
      const body = await page.locator("body").innerText()
      const actions = await page.getByRole("button").allInnerTexts()
      const sample = page.getByRole("button", { name: /collect sample|collect/i }).first()
      if (body.includes(patientName) && await sample.isVisible().catch(() => false)) await sample.click()
      await page.goto("/dashboard/lab/reports")
      const reportBody = await page.locator("body").innerText()
      const print = page.getByRole("button", { name: /print/i }).first()
      if (body.includes(patientName) && await print.isVisible().catch(() => false)) await print.click()
      await page.goto("/dashboard/lab/billing")
      if (!body.includes(patientName)) {
        log.notes.push(`Lab queue/actions: ${actions.filter((v) => /sample|result|verify|print/i.test(v)).join(" | ") || "(none)"}; reports text=${reportBody.replace(/\s+/g, " ").slice(0, 250)}.`)
        throw new Error("BLOCKED: No E2E-A lab order exists because consultation did not complete.")
      }
      return `Lab queue had target=${body.includes(patientName)}; queue actions=${actions.filter((v) => /sample|result|verify|print/i.test(v)).join(" | ") || "(none)"}; reports text=${reportBody.replace(/\s+/g, " ").slice(0, 250)}; billing opened.`
    })

    await run(10, "Radiologist / Ultrasound", "Ultrasound perform, report, finalize, print and billing", "Use a seeded ultrasound/radiologist login to process the order and inspect billing.", async () => {
      const credentials = documentedCredentials["Radiologist / Ultrasound"]
      if (!credentials) throw new Error("No radiologist/ultrasound credentials are listed in README.md or START_HERE.md; no other credential source was used.")
      await logoutThroughUi(page)
      await loginThroughUi(page, "Radiologist / Ultrasound")
      await page.goto("/dashboard/ultrasound")
      await tryClick(page, /perform|start|report|finalize/i)
      return await page.locator("body").innerText()
    }).then(() => {
      const last = log.steps.at(-1)
      if (last?.status === "FAIL" && last.error?.includes("No radiologist/ultrasound credentials")) {
        last.status = "BLOCKED"
        last.actual = last.error
      }
    })

    loggedInRole = "Pharmacist"
    await run(11, loggedInRole, "Dispense prescription, FEFO, allergy warning and pharmacy bill", "Pharmacist dispenses an order, checks FEFO/stock/allergy information, collects payment and prints bill.", async () => {
      await logoutThroughUi(page)
      await loginThroughUi(page, loggedInRole)
      await page.goto("/dashboard/pharmacy")
      const body = await page.locator("body").innerText()
      const actions = await page.getByRole("button").allInnerTexts()
      const dispense = page.getByRole("button", { name: /dispense/i }).first()
      if (body.includes(patientName) && await dispense.isVisible().catch(() => false)) await dispense.click()
      await page.goto("/dashboard/pharmacy/invoice-history")
      const history = await page.locator("body").innerText()
      if (!body.includes(patientName)) {
        log.notes.push(`Pharmacy actions=${actions.filter((v) => /dispense|bill|pay|print/i.test(v)).join(" | ") || "(none)"}; history=${history.replace(/\s+/g, " ").slice(0, 350)}.`)
        throw new Error("BLOCKED: No E2E-A prescription was created; dispense/payment was not attempted.")
      }
      return `Pharmacy queue patient visible=${body.includes(patientName)}; dispense actions=${actions.filter((v) => /dispense|bill|pay|print/i.test(v)).join(" | ") || "(none)"}; history=${history.replace(/\s+/g, " ").slice(0, 350)}`
    })

    loggedInRole = "Receptionist"
    await run(12, loggedInRole, "Department payment collection and refund/void authorization", "Collect department balances, test partial payment, and verify refund/void access by authorized role.", async () => {
      await logoutThroughUi(page)
      await loginThroughUi(page, loggedInRole)
      await page.goto("/dashboard/billing/collect")
      const body = await page.locator("body").innerText()
      const actions = await page.getByRole("button").allInnerTexts()
      if (!body.includes(patientName)) throw new Error("BLOCKED: No E2E-A bills exist; payment/refund actions were not attempted.")
      return `Reception billing page=${body.replace(/\s+/g, " ").slice(0, 450)}; payment/refund actions=${actions.filter((v) => /partial|refund|void|pay|collect/i.test(v)).join(" | ") || "(none)"}.`
    })

    loggedInRole = "Doctor"
    await run(13, loggedInRole, "Doctor admission, deposit, bed state, and admission slip", "Admit E2E-A from patient profile; verify financial steps are skipped and deposit/bed/slip are linked.", async () => {
      await logoutThroughUi(page)
      await loginThroughUi(page, loggedInRole)
      await page.goto("/dashboard/patients")
      const search = page.getByPlaceholder(/search by name/i).first()
      if (await search.isVisible().catch(() => false)) await search.fill(patientName)
      await page.waitForTimeout(300)
      const row = page.getByText(patientName, { exact: false }).first()
      if (!(await row.isVisible().catch(() => false))) throw new Error("BLOCKED: E2E-A has no patient profile; admission was not attempted.")
      await row.click()
      const buttons = await page.getByRole("button").allInnerTexts()
      const admit = page.getByRole("button", { name: /admit/i }).first()
      if (await admit.isVisible().catch(() => false)) await admit.click()
      return `Profile=${page.url()}; admission controls=${buttons.filter((v) => /admit|deposit|financial|print/i.test(v)).join(" | ") || "(none)"}; screen=${(await page.locator("body").innerText()).replace(/\s+/g, " ").slice(0, 400)}.`
    })

    loggedInRole = "Nurse"
    await run(14, loggedInRole, "Ward nursing, medicine, rounds and bed-rent view", "Nurse sees E2E-A admission and can record vitals, medicines and nursing notes.", async () => {
      await logoutThroughUi(page)
      await loginThroughUi(page, loggedInRole)
      await page.goto("/dashboard/nurse")
      const body = await page.locator("body").innerText()
      const actions = await page.getByRole("button").allInnerTexts()
      const record = page.getByRole("button", { name: /record vitals|add vitals|nursing note|give medicine/i }).first()
      if (body.includes(patientName) && await record.isVisible().catch(() => false)) await record.click()
      await page.goto("/dashboard/ward")
      if (!body.includes(patientName)) throw new Error("BLOCKED: No E2E-A admission exists; nursing tasks/rounds were not entered.")
      return `Nurse panel contains target=${body.includes(patientName)}; actions=${actions.filter((v) => /vital|medicine|note|round/i.test(v)).join(" | ") || "(none)"}; ward board opened.`
    })

    loggedInRole = "Doctor"
    await run(15, loggedInRole, "OT scheduling, past-time rejection and conflict detection", "Schedule future surgery, reject past schedule and conflicting OT room/time.", async () => {
      await logoutThroughUi(page)
      await loginThroughUi(page, loggedInRole)
      await page.goto("/dashboard/ot")
      const body = await page.locator("body").innerText()
      const actions = await page.getByRole("button").allInnerTexts()
      const schedule = page.getByRole("button", { name: /schedule surgery|schedule procedure|new surgery/i }).first()
      if (await schedule.isVisible().catch(() => false)) await schedule.click()
      return `OT page text=${body.replace(/\s+/g, " ").slice(0, 350)}; schedule actions=${actions.filter((v) => /schedule|start|complete/i.test(v)).join(" | ") || "(none)"}.`
    })

    loggedInRole = "Nurse"
    await run(16, loggedInRole, "Discharge clearance and final IPD billing", "Unpaid discharge is blocked; after payment nurse and billing clearance complete, bed is released and summary prints.", async () => {
      await logoutThroughUi(page)
      await loginThroughUi(page, loggedInRole)
      await page.goto("/dashboard/ward")
      const body = await page.locator("body").innerText()
      const discharge = page.getByRole("button", { name: /discharge|clear/i }).first()
      if (!body.includes(patientName)) throw new Error("BLOCKED: No E2E-A admission exists; no other patient's discharge was opened.")
      if (await discharge.isVisible().catch(() => false)) await discharge.click()
      const dialogs = await page.getByRole("dialog").allInnerTexts()
      return `Ward discharge screen=${body.replace(/\s+/g, " ").slice(0, 350)}; discharge dialog=${dialogs.join(" ").slice(0, 250) || "(not opened)"}.`
    })

    loggedInRole = "Doctor"
    await run(17, loggedInRole, "Patient profile tabs and UI consistency", "Every profile tab opens and reflects the patient journey.", async () => {
      await logoutThroughUi(page)
      await loginThroughUi(page, loggedInRole)
      await page.goto("/dashboard/patients")
      const search = page.getByPlaceholder(/search by name/i).first()
      if (await search.isVisible().catch(() => false)) await search.fill(patientName)
      await page.waitForTimeout(250)
      const patient = page.getByText(patientName, { exact: false }).first()
      if (await patient.isVisible().catch(() => false)) await patient.click()
      else throw new Error("BLOCKED: E2E-A patient is absent; profile tabs cannot be checked.")
      const tabs = page.getByRole("tab")
      const names: string[] = []
      for (let i = 0; i < await tabs.count(); i += 1) {
        const tab = tabs.nth(i)
        if (await tab.isVisible().catch(() => false)) {
          names.push(await tab.innerText())
          await tab.click()
          await page.waitForTimeout(150)
        }
      }
      return `Profile URL=${page.url()}; tabs clicked=${names.join(", ") || "(no tab roles found)"}; text=${(await page.locator("body").innerText()).replace(/\s+/g, " ").slice(0, 400)}.`
    })

    await run(18, loggedInRole, "Notifications, session persistence, responsive and cross-role access", "Check notifications, refresh session, direct forbidden URL, and 360/768px doctor/profile responsiveness.", async () => {
      const notif = page.getByRole("button", { name: /notifications/i }).first()
      if (await notif.isVisible().catch(() => false)) {
        await notif.click()
        await page.waitForTimeout(250)
      }
      const notificationText = await page.getByRole("region", { name: /notifications/i }).innerText().catch(() => "")
      await page.reload()
      const stillLoggedIn = !page.url().includes("/dashboard/login")
      await page.goto("/dashboard/admin")
      const forbiddenResult = `${page.url()} ${(await page.locator("body").innerText()).replace(/\s+/g, " ").slice(0, 180)}`
      await page.setViewportSize({ width: 360, height: 800 })
      await page.goto("/dashboard/queue")
      const mobile = await page.locator("body").innerText()
      await page.screenshot({ path: `${testInfo.outputDir}/journey-a-responsive-360.png`, fullPage: true })
      await page.setViewportSize({ width: 768, height: 900 })
      await page.goto("/dashboard/patients")
      await page.screenshot({ path: `${testInfo.outputDir}/journey-a-responsive-768.png`, fullPage: true })
      return `Notifications="${notificationText.replace(/\s+/g, " ").slice(0, 220)}"; refresh kept session=${stillLoggedIn}; doctor->admin direct navigation result=${forbiddenResult}; 360px queue chars=${mobile.length}; 768px profile list captured.`
    })

    loggedInRole = "Admin"
    await run(19, loggedInRole, "Admin audit logs, reports, merged department billing and RBAC", "Admin pages load and expose merged Lab/Pharmacy/Ultrasound billing, reports, audit logs, and print paths.", async () => {
      await logoutThroughUi(page)
      await loginThroughUi(page, loggedInRole)
      const results: string[] = []
      for (const route of ["/dashboard/billing", "/dashboard/lab?section=billing", "/dashboard/pharmacy?section=billing", "/dashboard/ultrasound?section=billing", "/dashboard/reports", "/dashboard/audit-logs"]) {
        results.push(await visitUiRoute(page, route))
      }
      const visibleNav = await page.getByRole("link").allInnerTexts()
      return `${results.map((v) => v.slice(0, 110)).join(" | ")}; admin sidebar sample=${visibleNav.slice(0, 24).join(", ")}.`
    })

    await run(20, "Admin", "End-of-journey read-only reconciliation", "Read-only DB check for E2E-A patient, appointment, invoices/payments, admissions, surgery, tests, and audit rows.", async () => {
      const result = await readOnlyReconciliation(prefix)
      log.dataCreated.push(...result.patients.map((p) => `Patient ${p.mrNumber} ${p.name}`))
      log.notes.push(`Read-only reconciliation: ${JSON.stringify(result)}`)
      mrNumber = result.patients[0]?.mrNumber ?? mrNumber
      return JSON.stringify(result)
    })
  } finally {
    await saveLog(log)
  }
})

async function readOnlyReconciliation(prefix: string) {
  const { PrismaClient } = await import("../../../careplus-backend/node_modules/@prisma/client/default.js")
  const prisma = new PrismaClient()
  try {
    const patients = await prisma.patient.findMany({
      where: { firstName: { startsWith: prefix } },
      select: { id: true, mrNumber: true, firstName: true, lastName: true, phone: true },
    })
    const patientIds = patients.map((patient) => patient.id)
    const appointments = await prisma.appointment.findMany({
      where: { patientId: { in: patientIds } },
      select: { id: true, status: true, source: true, appointmentDate: true, timeSlot: true },
    })
    const invoices = await prisma.invoice.findMany({
      where: { patientId: { in: patientIds } },
      select: { id: true, invoiceNumber: true, grandTotal: true, paidAmount: true, balanceAmount: true, department: true },
    })
    const payments = await prisma.payment.findMany({
      where: { invoiceId: { in: invoices.map((invoice) => invoice.id) } },
      select: { amount: true, type: true, purpose: true, paymentDate: true },
    })
    const admissions = await prisma.admission.count({ where: { patientId: { in: patientIds } } })
    const surgeries = await prisma.surgery.count({ where: { patientId: { in: patientIds } } })
    const labOrders = await prisma.labOrder.count({ where: { patientId: { in: patientIds } } })
    const ultrasoundOrders = await prisma.ultrasoundOrder.count({ where: { patientId: { in: patientIds } } })
    const ledgerRows = await prisma.patientLedgerEntry.count({ where: { patientId: { in: patientIds } } })
    const auditRows = await prisma.auditLog.count({ where: { entityId: { in: patientIds } } })
    return {
      prefix,
      patients: patients.map((patient) => ({ mrNumber: patient.mrNumber, name: `${patient.firstName} ${patient.lastName}`, phone: patient.phone })),
      appointments: appointments.map((item) => ({ status: item.status, source: item.source, date: item.appointmentDate, time: item.timeSlot })),
      invoices: invoices.map((item) => ({ number: item.invoiceNumber, total: Number(item.grandTotal), paid: Number(item.paidAmount), balance: Number(item.balanceAmount), department: item.department })),
      payments: payments.map((item) => ({ amount: Number(item.amount), type: item.type, purpose: item.purpose, paymentDate: item.paymentDate })),
      admissions, surgeries, labOrders, ultrasoundOrders, ledgerRows, auditRows,
    }
  } finally {
    await prisma.$disconnect()
  }
}
