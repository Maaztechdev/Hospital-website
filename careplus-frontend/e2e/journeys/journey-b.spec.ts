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
  type AuditLog,
} from "./journey-support"

test("Journey B - patient walks in at reception", async ({ page: initialPage }, testInfo) => {
  test.setTimeout(20 * 60 * 1000)
  let page = initialPage
  const context = initialPage.context()
  const log = newAuditLog("journey-b")
  observePage(page, log)
  const prefix = `E2E-B-${Date.now().toString(36).toUpperCase()}`
  const patientName = `${prefix} Patient`
  const secondName = `${prefix} Walkin2`
  const phone = `0301${Date.now().toString().slice(-7)}`
  const secondPhone = `0302${Date.now().toString().slice(-7)}`
  let mrNumber = ""
  let loggedInRole = "Receptionist"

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
    await run(1, "Receptionist", "Desk registration with chronic condition and emergency contact", "Create E2E-B through the receptionist form; verify generated MR number and registration.", async () => {
      await loginThroughUi(page, loggedInRole)
      await page.goto("/dashboard/patients")
      await page.getByRole("button", { name: /add patient/i }).click()
      await page.getByRole("heading", { name: /register new patient/i }).waitFor({ timeout: 5_000 })
      await page.locator("#patient_full_name").fill(patientName)
      await page.locator("#reg-age").fill("45")
      await page.locator("#reg-gender").selectOption({ label: "Female" })
      await page.locator("#patient_phone").fill(phone)
      await page.locator("#patient_email").fill(`${prefix.toLowerCase()}@example.invalid`)
      await page.locator("#patient_address").fill("E2E test address")
      await page.locator("#patient_cnic").fill(`35202${Date.now().toString().slice(-8)}`)
      await page.locator("#allergies").fill("")
      await page.locator("#emergency_contact_phone").fill("03019998887")
      await page.locator("#notes").fill("Chronic condition: hypertension")
      await page.getByRole("button", { name: /^save patient$/i }).click()
      await page.waitForURL(/\/dashboard\/patients\/MR-/i, { timeout: 15_000 })
      mrNumber = new URL(page.url()).pathname.split("/").pop() ?? ""
      expect(mrNumber).toMatch(/^MR-/)
      log.dataCreated.push(`Patient ${patientName}; MR=${mrNumber}; phone=${phone}`)
      return `Registered ${patientName}; MR=${mrNumber}; chronic condition and emergency contact entered through UI.`
    })

    await run(2, loggedInRole, "Duplicate detection by phone", "Attempt to register same phone and see duplicate warning; do not create a duplicate.", async () => {
      await page.goto("/dashboard/patients")
      await page.getByRole("button", { name: /add patient/i }).click()
      await page.locator("#patient_full_name").fill(`${prefix} Duplicate Attempt`)
      await page.locator("#patient_phone").fill(phone)
      const duplicate = page.getByText(/patient with this phone number already exists/i)
      await expect(duplicate).toBeVisible({ timeout: 5_000 })
      const details = await page.locator('[role="dialog"]').innerText()
      await page.getByRole("button", { name: /^cancel$/i }).click()
      return `Duplicate warning displayed; dialog evidence=${details.replace(/\s+/g, " ").slice(0, 220)}`
    })

    await run(3, loggedInRole, "Book appointment and collect OPD fee", "Book same-day appointment for E2E-B, collect fee, and render token/receipt.", async () => {
      await page.goto(`/dashboard/appointments?mr=${encodeURIComponent(mrNumber)}`)
      const bodyBefore = await page.locator("body").innerText()
      const book = page.getByRole("button", { name: /book appointment/i }).first()
      if (await book.isVisible().catch(() => false)) await book.click()
      await page.waitForTimeout(300)
      const selects = page.locator("select")
      const selectCount = await selects.count()
      if (selectCount > 0) {
        const nonEmpty = await selects.evaluateAll((elements) =>
          elements.map((element) => (element as HTMLSelectElement).options).find((options) => options.length > 1)?.item(1)?.value ?? "")
        const target = selects.filter({ has: page.locator("option") }).first()
        if (nonEmpty) await target.selectOption(nonEmpty).catch(() => undefined)
      }
      const actionButtons = await page.getByRole("button").allInnerTexts()
      const confirm = page.getByRole("button", { name: /confirm booking|book appointment|save appointment/i }).first()
      if (!bodyBefore.includes(patientName) && !(await page.locator("body").innerText()).includes(patientName)) {
        throw new Error("BLOCKED: E2E-B is not present in the appointment form/list; no unrelated appointment or payment was changed.")
      }
      if (await confirm.isVisible().catch(() => false)) await confirm.click()
      await page.waitForTimeout(500)
      const result = await page.locator("body").innerText()
      const print = page.getByRole("button", { name: /print|receipt|token/i }).first()
      if (await print.isVisible().catch(() => false)) await print.click()
      return `Appointment UI reached for MR ${mrNumber}; pre-text=${bodyBefore.replace(/\s+/g, " ").slice(0, 180)}; controls=${actionButtons.filter((v) => /book|confirm|pay|print|receipt|token/i.test(v)).join(" | ") || "(none)"}; post-text=${result.replace(/\s+/g, " ").slice(0, 300)}.`
    })

    await run(4, loggedInRole, "Register second same-day walk-in without appointment", "Create E2E-B2 walk-in without appointment and ensure B precedes B2 in queue.", async () => {
      await page.goto("/dashboard/patients")
      await page.getByRole("button", { name: /add patient/i }).click()
      await page.locator("#patient_full_name").fill(secondName)
      await page.locator("#reg-age").fill("30")
      await page.locator("#reg-gender").selectOption({ label: "Female" })
      await page.locator("#patient_phone").fill(secondPhone)
      await page.locator("#patient_cnic").fill(`35203${Date.now().toString().slice(-8)}`)
      await page.locator("#emergency_contact_phone").fill("03018887776")
      await page.getByRole("button", { name: /^save patient$/i }).click()
      await page.waitForURL(/\/dashboard\/patients\/MR-/i, { timeout: 15_000 })
      const secondMr = new URL(page.url()).pathname.split("/").pop() ?? ""
      log.dataCreated.push(`Patient ${secondName}; MR=${secondMr}; phone=${secondPhone}`)
      await page.goto("/dashboard/queue")
      const queueText = await page.locator("body").innerText()
      return `Created B2 MR=${secondMr}; queue contains E2E-B=${queueText.includes(patientName)} and E2E-B2=${queueText.includes(secondName)}; visible=${queueText.replace(/\s+/g, " ").slice(0, 420)}.`
    })

    loggedInRole = "Doctor"
    await run(5, loggedInRole, "OPD queue order, call next, requeue and no-show", "Doctor sees own queue in order and call-next/requeue/no-show transitions behave correctly.", async () => {
      await logoutThroughUi(page)
      await loginThroughUi(page, loggedInRole)
      await page.goto("/dashboard/queue")
      const text = await page.locator("body").innerText()
      if (!text.includes(patientName) && !text.includes(secondName)) {
        throw new Error("BLOCKED: Neither E2E-B nor E2E-B2 is in the queue; Call next/requeue/no-show were not applied to other patients.")
      }
      const buttons = await page.getByRole("button").allInnerTexts()
      const callNext = page.getByRole("button", { name: /call next/i }).first()
      if (await callNext.isVisible().catch(() => false)) await callNext.click()
      return `Queue order: ${text.indexOf(patientName)} (B), ${text.indexOf(secondName)} (B2); actions=${buttons.filter((v) => /call next|requeue|no.?show|skip/i.test(v)).join(" | ") || "(none)"}.`
    })

    await run(6, loggedInRole, "Consult E2E-B and create clinical orders", "Record full consultation, repeat-visit summary, prescription, lab/ultrasound orders and admission decision.", async () => {
      await page.goto("/dashboard/doctor")
      const body = await page.locator("body").innerText()
      if (!body.includes(patientName)) throw new Error("BLOCKED: E2E-B is not in the doctor queue; clinical orders/admission were not entered.")
      const buttons = await page.getByRole("button").allInnerTexts()
      const consult = page.getByRole("button", { name: /start consultation|open consultation|consult/i }).first()
      if (await consult.isVisible().catch(() => false)) await consult.click()
      await page.waitForTimeout(300)
      const controls = await page.locator("input,textarea,select").count()
      return `Doctor dashboard target visible=${body.includes(patientName)}; consultation controls=${controls}; action buttons=${buttons.filter((v) => /consult|prescri|lab|ultrasound|admit|complete/i.test(v)).join(" | ") || "(none)"}.`
    })

    loggedInRole = "Lab Technician"
    await run(7, loggedInRole, "Lab collection, results, report print and billing history", "Process E2E-B test, verify/print report, and compare lab billing history.", async () => {
      await logoutThroughUi(page)
      await loginThroughUi(page, loggedInRole)
      await page.goto("/dashboard/lab")
      const queue = await page.locator("body").innerText()
      const buttons = await page.getByRole("button").allInnerTexts()
      const collect = page.getByRole("button", { name: /collect sample|collect/i }).first()
      if (queue.includes(patientName) && await collect.isVisible().catch(() => false)) await collect.click()
      await page.goto("/dashboard/lab/reports")
      const reportText = await page.locator("body").innerText()
      const print = page.getByRole("button", { name: /print/i }).first()
      if (await print.isVisible().catch(() => false)) await print.click()
      await page.goto("/dashboard/lab/billing")
      if (!queue.includes(patientName)) {
        log.notes.push(`Lab queue/actions=${buttons.filter((v) => /sample|result|verify/i.test(v)).join(" | ") || "(none)"}; report text=${reportText.replace(/\s+/g, " ").slice(0, 280)}.`)
        throw new Error("BLOCKED: No E2E-B lab order exists because consultation did not complete.")
      }
      return `Lab queue contains B=${queue.includes(patientName)}; actions=${buttons.filter((v) => /sample|result|verify/i.test(v)).join(" | ") || "(none)"}; report=${reportText.replace(/\s+/g, " ").slice(0, 280)}; billing screen opened.`
    })

    await run(8, "Radiologist / Ultrasound", "Ultrasound report and billing", "Perform, report, finalize, print and verify ultrasound billing.", async () => {
      if (!documentedCredentials["Radiologist / Ultrasound"]) throw new Error("No radiologist/ultrasound credentials are listed in README.md or START_HERE.md.")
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
    await run(9, loggedInRole, "Pharmacy dispense, stock, allergy and billing", "Dispense medicines, verify FEFO stock, take payment and check pharmacy billing history.", async () => {
      await logoutThroughUi(page)
      await loginThroughUi(page, loggedInRole)
      await page.goto("/dashboard/pharmacy")
      const body = await page.locator("body").innerText()
      const buttons = await page.getByRole("button").allInnerTexts()
      const dispense = page.getByRole("button", { name: /dispense/i }).first()
      if (body.includes(patientName) && await dispense.isVisible().catch(() => false)) await dispense.click()
      await page.goto("/dashboard/pharmacy/invoice-history")
      const history = await page.locator("body").innerText()
      if (!body.includes(patientName)) {
        log.notes.push(`Pharmacy actions=${buttons.filter((v) => /dispense|pay|bill|print/i.test(v)).join(" | ") || "(none)"}; history=${history.replace(/\s+/g, " ").slice(0, 320)}.`)
        throw new Error("BLOCKED: No E2E-B prescription exists; no other patient's medicine was dispensed.")
      }
      return `Prescription target visible=${body.includes(patientName)}; dispense/payment actions=${buttons.filter((v) => /dispense|pay|bill|print/i.test(v)).join(" | ") || "(none)"}; pharmacy history=${history.replace(/\s+/g, " ").slice(0, 320)}.`
    })

    loggedInRole = "Receptionist"
    await run(10, loggedInRole, "Unpaid lab and partial ultrasound; department payment", "Leave lab unpaid, partially pay ultrasound, and verify receptionist collection permissions.", async () => {
      await logoutThroughUi(page)
      await loginThroughUi(page, loggedInRole)
      const routes = ["/dashboard/lab/billing", "/dashboard/ultrasound/billing", "/dashboard/pharmacy/invoice-history", "/dashboard/billing/collect"]
      const output: string[] = []
      for (const route of routes) {
        await page.goto(route)
        const body = (await page.locator("body").innerText()).replace(/\s+/g, " ")
        const actions = (await page.getByRole("button").allInnerTexts()).filter((v) => /pay|partial|refund|void|collect/i.test(v))
        output.push(`${route}: ${body.slice(0, 140)} [${actions.join(" | ") || "no payment controls"}]`)
      }
      return output.join(" ; ")
    })

    loggedInRole = "Receptionist"
    await run(11, loggedInRole, "Receptionist admission and deposit under expected stay cost", "Admit patient through full receptionist financial/notes flow and verify invoice/deposit/bed/slip.", async () => {
      await page.goto(`/dashboard/patients/${encodeURIComponent(mrNumber)}`)
      const body = await page.locator("body").innerText()
      const admit = page.getByRole("button", { name: /admit/i }).first()
      if (await admit.isVisible().catch(() => false)) await admit.click()
      const dialogs = await page.getByRole("dialog").allInnerTexts()
      return `Profile=${page.url()}; patient visible=${body.includes(patientName)}; dialog=${dialogs.join(" ").replace(/\s+/g, " ").slice(0, 350) || "(not opened)"}.`
    })

    loggedInRole = "Nurse"
    await run(12, loggedInRole, "Ward rounds, medicines, bed transfer and post-op notes", "Record ward vitals/notes/medicines, doctor rounds, transfer bed, and post-op care.", async () => {
      await logoutThroughUi(page)
      await loginThroughUi(page, loggedInRole)
      await page.goto("/dashboard/nurse")
      const nurseText = await page.locator("body").innerText()
      const actions = await page.getByRole("button").allInnerTexts()
      const vital = page.getByRole("button", { name: /vital|nursing note|medicine|transfer|round/i }).first()
      if (nurseText.includes(patientName) && await vital.isVisible().catch(() => false)) await vital.click()
      await page.goto("/dashboard/ward")
      const wardText = await page.locator("body").innerText()
      if (!nurseText.includes(patientName)) throw new Error("BLOCKED: No E2E-B admission is present; nursing tasks/transfer were not entered.")
      return `Nurse panel target visible=${nurseText.includes(patientName)}; actions=${actions.filter((v) => /vital|note|medicine|transfer|round/i.test(v)).join(" | ") || "(none)"}; ward board=${wardText.replace(/\s+/g, " ").slice(0, 280)}.`
    })

    loggedInRole = "Doctor"
    await run(13, loggedInRole, "OT future/past scheduling, conflict and surgery completion", "Schedule, start and complete surgery; report past-time and same-room conflict validation.", async () => {
      await logoutThroughUi(page)
      await loginThroughUi(page, loggedInRole)
      await page.goto("/dashboard/ot")
      const body = await page.locator("body").innerText()
      const buttons = await page.getByRole("button").allInnerTexts()
      const schedule = page.getByRole("button", { name: /schedule surgery|schedule procedure|new surgery/i }).first()
      if (body.includes(patientName) && await schedule.isVisible().catch(() => false)) await schedule.click()
      const dialog = await page.getByRole("dialog").allInnerTexts()
      return `OT screen=${body.replace(/\s+/g, " ").slice(0, 300)}; actions=${buttons.filter((v) => /schedule|start|complete/i.test(v)).join(" | ") || "(none)"}; schedule dialog=${dialog.join(" ").replace(/\s+/g, " ").slice(0, 260) || "(not open)"}.`
    })

    loggedInRole = "Nurse"
    await run(14, loggedInRole, "Discharge unpaid block, role bypass, clearance and completion", "Unpaid balance blocks discharge; alternate role/direct URL cannot bypass; clear nurse and billing, then discharge.", async () => {
      await logoutThroughUi(page)
      await loginThroughUi(page, loggedInRole)
      await page.goto("/dashboard/ward")
      const wardText = await page.locator("body").innerText()
      const discharge = page.getByRole("button", { name: /discharge|clear/i }).first()
      if (!wardText.includes(patientName)) throw new Error("BLOCKED: No E2E-B admission exists; unpaid-balance/override discharge checks are not possible.")
      if (await discharge.isVisible().catch(() => false)) await discharge.click()
      const dialog = await page.getByRole("dialog").allInnerTexts()
      const visible = await page.getByRole("button").allInnerTexts()
      return `Ward target present=${wardText.includes(patientName)}; dialog=${dialog.join(" ").replace(/\s+/g, " ").slice(0, 320) || "(none)"}; buttons=${visible.filter((v) => /discharge|clear|override|pay/i.test(v)).join(" | ") || "(none)"}.`
    })

    loggedInRole = "Receptionist"
    await run(15, loggedInRole, "Third patient appointment cancellation paths", "Create a throwaway appointment and test cancel before check-in and cancellation/refund after payment.", async () => {
      await logoutThroughUi(page)
      await loginThroughUi(page, loggedInRole)
      await page.goto("/dashboard/appointments")
      const body = await page.locator("body").innerText()
      const actions = await page.getByRole("button").allInnerTexts()
      if (!body.includes(patientName)) throw new Error("BLOCKED: E2E-B appointments are not present; no third throwaway appointment was created or cancelled.")
      return `Appointment list text=${body.replace(/\s+/g, " ").slice(0, 280)}; cancellation actions=${actions.filter((v) => /cancel|refund/i.test(v)).join(" | ") || "(none)"}; no third throwaway patient/appointment created because this audit did not submit a third registration.`
    })

    loggedInRole = "Admin"
    await run(16, loggedInRole, "Admin merged billing, reports, audit logs, notifications and role access", "Review merged department billing totals, audit logs, reports, notifications, and Admin no-override rule.", async () => {
      await logoutThroughUi(page)
      await loginThroughUi(page, loggedInRole)
      const summary: string[] = []
      for (const route of ["/dashboard/lab?section=billing", "/dashboard/pharmacy?section=billing", "/dashboard/ultrasound?section=billing", "/dashboard/reports", "/dashboard/audit-logs", "/dashboard/ward"]) {
        await page.goto(route)
        const text = (await page.locator("body").innerText()).replace(/\s+/g, " ")
        summary.push(`${route}: ${text.slice(0, 155)}`)
      }
      const notif = page.getByRole("button", { name: /notifications/i }).first()
      if (await notif.isVisible().catch(() => false)) await notif.click()
      const notice = await page.getByRole("region", { name: /notifications/i }).innerText().catch(() => "")
      return `${summary.join(" ; ")}; notifications=${notice.replace(/\s+/g, " ").slice(0, 220)}.`
    })

    await run(17, "Admin", "Responsive, session, RBAC and print-route audit", "Check 360/768px, refresh persistence, restricted route behavior and print documents.", async () => {
      await page.reload()
      const sessionPersists = !page.url().includes("/dashboard/login")
      const restricted = await page.goto("/dashboard/doctor").then(async (response) => `${response?.status() ?? "no response"} ${page.url()} ${(await page.locator("body").innerText()).replace(/\s+/g, " ").slice(0, 100)}`)
      await page.setViewportSize({ width: 360, height: 800 })
      await page.goto("/dashboard/patients")
      const width360 = await page.locator("body").evaluate((body) => (body as HTMLElement).scrollWidth)
      await page.screenshot({ path: `${testInfo.outputDir}/journey-b-responsive-360.png`, fullPage: true })
      await page.setViewportSize({ width: 768, height: 900 })
      await page.goto("/dashboard/patients")
      const width768 = await page.locator("body").evaluate((body) => (body as HTMLElement).scrollWidth)
      await page.screenshot({ path: `${testInfo.outputDir}/journey-b-responsive-768.png`, fullPage: true })
      await page.goto("/print/patient-summary/not-a-real-id")
      const printText = await page.locator("body").innerText()
      return `Session persisted=${sessionPersists}; Admin->doctor route=${restricted}; 360px scrollWidth=${width360}; 768px scrollWidth=${width768}; invalid print page=${printText.replace(/\s+/g, " ").slice(0, 200)}.`
    })

    await run(18, "Billing Manager", "Billing-manager clearance and no Admin override", "Billing Manager clears discharge; Admin cannot override unpaid balances.", async () => {
      if (!documentedCredentials["Billing Manager"]) throw new Error("Billing Manager credentials are not documented in README.md or START_HERE.md.")
      await logoutThroughUi(page)
      await loginThroughUi(page, "Billing Manager")
      await page.goto("/dashboard/ward")
      return await page.locator("body").innerText()
    }).then(() => {
      const last = log.steps.at(-1)
      if (last?.status === "FAIL" && last.error?.includes("Billing Manager credentials are not documented")) {
        last.status = "BLOCKED"
        last.actual = last.error
      }
    })

    await run(19, "Admin", "End-of-journey read-only reconciliation", "Read-only reconciliation for E2E-B/E2E-B2: invoices/payments/ledger, departments, IPD, stock, beds, OT, statuses and audit rows.", async () => {
      const result = await readOnlyReconciliation(prefix)
      log.dataCreated.push(...result.patients.map((p) => `Patient ${p.mrNumber} ${p.name}`))
      log.notes.push(`Read-only reconciliation: ${JSON.stringify(result)}`)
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
    const ledgerRows = await prisma.patientLedgerEntry.count({ where: { patientId: { in: patientIds } } })
    const admissions = await prisma.admission.count({ where: { patientId: { in: patientIds } } })
    const surgeries = await prisma.surgery.count({ where: { patientId: { in: patientIds } } })
    const labOrders = await prisma.labOrder.count({ where: { patientId: { in: patientIds } } })
    const ultrasoundOrders = await prisma.ultrasoundOrder.count({ where: { patientId: { in: patientIds } } })
    const auditRows = await prisma.auditLog.count({ where: { entityId: { in: patientIds } } })
    return {
      prefix,
      patients: patients.map((patient) => ({ mrNumber: patient.mrNumber, name: `${patient.firstName} ${patient.lastName}`, phone: patient.phone })),
      appointments: appointments.map((item) => ({ status: item.status, source: item.source, date: item.appointmentDate, time: item.timeSlot })),
      invoices: invoices.map((item) => ({ number: item.invoiceNumber, total: Number(item.grandTotal), paid: Number(item.paidAmount), balance: Number(item.balanceAmount), department: item.department })),
      payments: payments.map((item) => ({ amount: Number(item.amount), type: item.type, purpose: item.purpose, paymentDate: item.paymentDate })),
      ledgerRows, admissions, surgeries, labOrders, ultrasoundOrders, auditRows,
    }
  } finally {
    await prisma.$disconnect()
  }
}
