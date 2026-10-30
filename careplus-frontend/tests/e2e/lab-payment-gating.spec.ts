import { test, expect, type APIRequestContext } from "@playwright/test"
import { admin, apiBase, login, openDashboard } from "./test-helpers"

const ROLES_TO_CHECK = [
  {
    role: "LAB_TECHNICIAN",
    email: "labtech@careplus.local",
    password: "Staff@12345",
    canReceivePayment: true,
    canVoidInvoice: false,
  },
  {
    role: "RECEPTIONIST",
    email: "reception@careplus.local",
    password: "Staff@12345",
    canReceivePayment: true,
    canVoidInvoice: false,
  },
  {
    role: "BILLING_MANAGER",
    email: "billing-manager@careplus.local",
    password: "Billing@12345",
    canReceivePayment: true,
    canVoidInvoice: true,
  },
]

async function setupLabOrderWithInvoice(request: APIRequestContext) {
  const adminSession = await login(request, admin)
  const headers = { Authorization: `Bearer ${adminSession.accessToken}` }
  const suffix = `${Date.now()}${Math.floor(Math.random() * 1000)}`

  // 1. Create patient
  const patientRes = await request.post(`${apiBase}/patients`, {
    headers,
    data: {
      firstName: "LabGating",
      lastName: `Patient${suffix}`,
      phone: `0300${suffix.slice(-7)}`,
      age: 28,
      gender: "FEMALE",
      address: "Lahore",
    },
  })
  expect(patientRes.ok(), await patientRes.text()).toBeTruthy()
  const patient = (await patientRes.json()).data

  // 2. Get tests
  const testsRes = await request.get(`${apiBase}/lab/tests?limit=1`, { headers })
  expect(testsRes.ok(), await testsRes.text()).toBeTruthy()
  const testItems = (await testsRes.json()).data
  const testId = testItems.items ? testItems.items[0].id : testItems[0].id

  // 3. Create lab order
  const orderRes = await request.post(`${apiBase}/lab/orders`, {
    headers,
    data: {
      patientId: patient.id,
      testId,
      priority: "ROUTINE",
      sampleType: "Blood",
    },
  })
  expect(orderRes.ok(), await orderRes.text()).toBeTruthy()
  const order = (await orderRes.json()).data

  // 4. Generate invoice
  const invoiceRes = await request.post(`${apiBase}/lab/orders/${order.id}/invoice`, { headers })
  expect(invoiceRes.ok(), await invoiceRes.text()).toBeTruthy()

  return order.id as string
}

test.describe("LabOrderDetail Billing Action Role Gating", () => {
  let sharedOrderId: string

  test.beforeAll(async ({ request }) => {
    sharedOrderId = await setupLabOrderWithInvoice(request)
  })

  for (const spec of ROLES_TO_CHECK) {
    test(`Role ${spec.role}: Receive payment is ${spec.canReceivePayment ? "visible" : "hidden"} and Void invoice is ${spec.canVoidInvoice ? "visible" : "hidden"}`, async ({ page, request }) => {
      const session = await login(request, { email: spec.email, password: spec.password })
      await openDashboard(page, session, `/dashboard/lab/${sharedOrderId}`)

      // Wait for page header and invoice summary
      await expect(page.getByText(/Invoice summary/i)).toBeVisible({ timeout: 15000 })

      const receivePaymentButton = page.getByRole("button", { name: "Receive Payment" })
      const voidInvoiceButton = page.getByRole("button", { name: "Void Invoice" })

      if (spec.canReceivePayment) {
        await expect(receivePaymentButton).toBeVisible()
      } else {
        await expect(receivePaymentButton).toHaveCount(0)
      }

      if (spec.canVoidInvoice) {
        await expect(voidInvoiceButton).toBeVisible()
      } else {
        await expect(voidInvoiceButton).toHaveCount(0)
      }
    })
  }
})
