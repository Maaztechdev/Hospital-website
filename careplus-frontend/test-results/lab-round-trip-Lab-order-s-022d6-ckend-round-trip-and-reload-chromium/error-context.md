# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: lab-round-trip.spec.ts >> Lab order survives the complete backend round trip and reload
- Location: tests\e2e\lab-round-trip.spec.ts:18:1

# Error details

```
Error: expect(received).toBeTruthy()

Received: false
```

# Test source

```ts
  1  | import { test, expect, type APIRequestContext } from "@playwright/test"
  2  | 
  3  | const apiBase = process.env.PLAYWRIGHT_API_URL ?? "http://127.0.0.1:4000/api/v1"
  4  | const admin = { email: "admin@careplus.local", password: "Admin@12345" }
  5  | 
  6  | async function apiLogin(request: APIRequestContext) {
  7  |   const response = await request.post(`${apiBase}/auth/login`, { data: admin })
  8  |   expect(response.ok()).toBeTruthy()
  9  |   return (await response.json()).data as { accessToken: string; refreshToken: string }
  10 | }
  11 | 
  12 | async function apiGet(request: APIRequestContext, path: string, token: string) {
  13 |   const response = await request.get(`${apiBase}${path}`, { headers: { Authorization: `Bearer ${token}` } })
> 14 |   expect(response.ok()).toBeTruthy()
     |                         ^ Error: expect(received).toBeTruthy()
  15 |   return (await response.json()).data
  16 | }
  17 | 
  18 | test("Lab order survives the complete backend round trip and reload", async ({ page, request }) => {
  19 |   const session = await apiLogin(request)
  20 |   const token = session.accessToken
  21 |   const patients = await apiGet(request, "/patients?limit=1", token)
  22 |   const tests = await apiGet(request, "/lab/tests", token)
  23 |   const parameters = tests[0].parameters ?? []
  24 |   const numericIndex = parameters.findIndex((parameter: { resultType: string }) => parameter.resultType === "NUMERIC")
  25 |   const values = parameters.map((parameter: { id: string; resultType: string; ranges: Array<{ gender: string; low?: number | string | null; high?: number | string | null; criticalLow?: number | string | null; criticalHigh?: number | string | null }> }) => {
  26 |     if (parameter.resultType !== "NUMERIC") return { parameterId: parameter.id, value: "Observed" }
  27 |     const range = parameter.ranges.find((item) => item.gender === patients[0].gender) ?? parameter.ranges.find((item) => item.gender === "ANY")
  28 |     const low = range?.low == null ? null : Number(range.low)
  29 |     const high = range?.high == null ? null : Number(range.high)
  30 |     const criticalLow = range?.criticalLow == null ? null : Number(range.criticalLow)
  31 |     const criticalHigh = range?.criticalHigh == null ? null : Number(range.criticalHigh)
  32 |     const candidate = low != null && high != null ? (low + high) / 2
  33 |       : low != null ? Math.max(low, criticalLow == null ? low : criticalLow + 1)
  34 |         : high != null ? Math.min(high, criticalHigh == null ? high : criticalHigh - 1)
  35 |           : 5.4
  36 |     return { parameterId: parameter.id, value: String(candidate) }
  37 |   })
  38 |   const createResponse = await request.post(`${apiBase}/lab/orders`, {
  39 |     headers: { Authorization: `Bearer ${token}` },
  40 |     data: { patientId: patients[0].id, testId: tests[0].id, priority: "ROUTINE", sampleType: "Blood" },
  41 |   })
  42 |   expect(createResponse.ok(), await createResponse.text()).toBeTruthy()
  43 |   const order = (await createResponse.json()).data
  44 |   expect(order.orderNumber).toMatch(/^LAB-\d{4}-\d{6}$/)
  45 | 
  46 |   const headers = { Authorization: `Bearer ${token}` }
  47 |   const statusResponse = await request.patch(`${apiBase}/lab/orders/${order.id}/sample-status`, { headers, data: { status: "SAMPLE_COLLECTED" } })
  48 |   expect(statusResponse.ok()).toBeTruthy()
  49 |   if (parameters.length) {
  50 |     const missingValueResponse = await request.post(`${apiBase}/lab/orders/${order.id}/results`, { headers, data: { parameters: values.slice(1) } })
  51 |     expect(missingValueResponse.status()).toBe(400)
  52 |     if (numericIndex >= 0) {
  53 |       const invalidValueResponse = await request.post(`${apiBase}/lab/orders/${order.id}/results`, { headers, data: { parameters: values.map((item: { parameterId: string; value: string }, index: number) => index === numericIndex ? { ...item, value: "not a number" } : item) } })
  54 |       expect(invalidValueResponse.status()).toBe(400)
  55 |     }
  56 |   }
  57 |   const resultPayload = parameters.length ? { parameters: values, technicianNotes: "Round trip test", reportRemarks: "Round trip printed remark" } : { resultValue: "5.4", unit: "mmol/L", referenceRange: "3.9 - 5.5", interpretation: "NORMAL" as const, technicianNotes: "Round trip test", reportRemarks: "Round trip printed remark" }
  58 |   const resultResponse = await request.post(`${apiBase}/lab/orders/${order.id}/results`, { headers, data: resultPayload })
  59 |   expect(resultResponse.ok()).toBeTruthy()
  60 |   if (parameters.length) {
  61 |     const updatedFirstValue = parameters[0].resultType === "NUMERIC" ? String(Number(values[0].value) + 0.01) : "Observed v2"
  62 |     const secondValues = values.map((item: { parameterId: string; value: string }, index: number) => index === 0 ? { ...item, value: updatedFirstValue } : item)
  63 |     const secondVersion = await request.post(`${apiBase}/lab/orders/${order.id}/results`, { headers, data: { parameters: secondValues, reportRemarks: "Version two" } })
  64 |     expect(secondVersion.ok(), await secondVersion.text()).toBeTruthy()
  65 |     const orderWithHistory = await apiGet(request, `/lab/orders/${order.id}`, token)
  66 |     expect(orderWithHistory.results).toHaveLength(2)
  67 |     expect(orderWithHistory.results.filter((item: { supersededById?: string | null }) => !item.supersededById)).toHaveLength(1)
  68 |   }
  69 |   const verifyResponse = await request.post(`${apiBase}/lab/orders/${order.id}/verify`, { headers })
  70 |   expect(verifyResponse.ok()).toBeTruthy()
  71 |   const verifiedOrder = (await verifyResponse.json()).data
  72 |   expect(verifiedOrder.verifiedBy).toBeTruthy()
  73 |   expect(verifiedOrder.verifiedAt).toBeTruthy()
  74 |   expect(verifiedOrder.verifier.name).toBeTruthy()
  75 |   const attachmentResponse = await request.post(`${apiBase}/lab/orders/${order.id}/attachments`, { headers, multipart: { file: { name: "lab-round-trip.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.4\nE2E lab report") } } })
  76 |   expect(attachmentResponse.ok(), await attachmentResponse.text()).toBeTruthy()
  77 | 
  78 |   await page.goto("/dashboard/login")
  79 |   await page.evaluate((tokens) => {
  80 |     sessionStorage.setItem("careplus.accessToken", tokens.accessToken)
  81 |     sessionStorage.setItem("careplus.refreshToken", tokens.refreshToken)
  82 |   }, session)
  83 |   await page.goto("/dashboard/admin")
  84 |   await expect(page).toHaveURL(/\/dashboard\/admin$/)
  85 |   await page.goto(`/dashboard/lab/${order.id}`)
  86 |   await expect(page.getByText(order.orderNumber, { exact: true }).first()).toBeVisible()
  87 |   await expect(page.getByText("Verified", { exact: true }).last()).toBeVisible()
  88 |   await expect(page.getByText(new RegExp(`Verified by ${verifiedOrder.verifier.name}`))).toBeVisible()
  89 |   if (parameters.length) await expect(page.getByText(parameters[0].resultType === "NUMERIC" ? String(Number(values[0].value) + 0.01) : "Observed v2", { exact: true }).first()).toBeVisible()
  90 |   else await expect(page.getByText("5.4", { exact: true })).toBeVisible()
  91 |   await expect(page.getByText("Report remarks: Version two", { exact: true })).toBeVisible()
  92 |   await expect(page.getByText("Attached report: lab-round-trip.pdf", { exact: true })).toBeVisible()
  93 |   await page.reload()
  94 |   await expect(page.getByText("Verified", { exact: true }).last()).toBeVisible()
  95 |   if (!parameters.length) await expect(page.getByText("5.4", { exact: true })).toBeVisible()
  96 | })
```