import * as React from "react"
import { useNavigate, useSearchParams } from "react-router-dom"
import { Receipt, Wallet, AlertCircle, BedDouble, FlaskConical, Pill, Plus } from "lucide-react"
import { StatCard } from "@/dashboard/components/StatCard"
import { DataTable } from "@/dashboard/components/DataTable"
import { StatusBadge, toneFor } from "@/dashboard/components/StatusBadge"
import { DashboardPageHeader } from "@/dashboard/components/Layout"
import { FilterBar, FilterSelect } from "@/dashboard/components/Primitives"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { formatCurrency, formatDate, getHospitalDateKey } from "@/dashboard/lib/format"
import { BarChartWidget } from "@/dashboard/components/charts/Charts"
import { CreateInvoiceModal } from "@/dashboard/pages/billing/CreateInvoiceModal"
import { api, toInvoice, type ApiError } from "@/lib/api"
import { useToast } from "@/hooks/use-toast"
import type { ApiInvoiceDepartment } from "@/lib/api"
import { useDashboard } from "@/dashboard/store/DashboardContext"

function invoiceTotal(items: { qty: number; unitPrice: number; discount: number }[]) {
  return items.reduce((s, li) => s + li.qty * li.unitPrice - li.discount, 0)
}

export default function BillingDashboard() {
  const { toast } = useToast()
  const { currentUser } = useDashboard()
  const navigate = useNavigate()
  const [params] = useSearchParams()
  const [search, setSearch] = React.useState("")
  const [statusFilter, setStatusFilter] = React.useState("all")
  const [departmentFilter, setDepartmentFilter] = React.useState("all")
  const [dateFrom, setDateFrom] = React.useState("")
  const [dateTo, setDateTo] = React.useState("")
  const [createOpen, setCreateOpen] = React.useState(false)
  const [todayRevenue, setTodayRevenue] = React.useState<Awaited<ReturnType<typeof api.getReportsRevenueSummary>> | null>(null)
  const [invoicePage, setInvoicePage] = React.useState<Awaited<ReturnType<typeof api.listInvoicesPage>> | null>(null)
  const [invoiceLoading, setInvoiceLoading] = React.useState(true)
  const [page, setPage] = React.useState(1)
  const pageSize = 20
  const filtered = React.useMemo(() => invoicePage?.data.map((invoice) => toInvoice(invoice)) ?? [], [invoicePage])
  const totalInvoices = invoicePage?.pagination.total ?? 0
  const totalPages = Math.max(1, Math.ceil(totalInvoices / pageSize))
  const isReceptionist = currentUser?.role === "receptionist"
  const availableDepartments: ApiInvoiceDepartment[] = currentUser?.role === "admin" || currentUser?.role === "billing_manager"
    ? ["RECEPTION", "LAB", "PHARMACY", "ULTRASOUND", "IPD"]
    : currentUser?.role === "receptionist"
      ? ["RECEPTION"]
      : currentUser?.role === "lab_technician"
        ? ["LAB"]
        : currentUser?.role === "pharmacist"
          ? ["PHARMACY"]
          : currentUser?.role === "ultrasound_tech" || currentUser?.role === "ultrasound_technician"
            ? ["ULTRASOUND"]
            : []

  React.useEffect(() => {
    let cancelled = false
    setInvoiceLoading(true)
    api.listInvoicesPage({
      search: search.trim() || undefined,
      status: statusFilter === "all" ? undefined : statusFilter,
      department: isReceptionist ? "RECEPTION" : departmentFilter === "all" ? undefined : departmentFilter as ApiInvoiceDepartment,
      dateFrom: dateFrom || undefined,
      dateTo: dateTo || undefined,
      page,
      pageSize,
    })
      .then((result) => { if (!cancelled) setInvoicePage(result) })
      .catch((error: ApiError) => {
        if (!cancelled) toast({ title: "Unable to load invoices", description: error.message, variant: "error" })
      })
      .finally(() => { if (!cancelled) setInvoiceLoading(false) })
    return () => { cancelled = true }
  }, [page, pageSize, search, statusFilter, departmentFilter, dateFrom, dateTo, toast, isReceptionist])

  const today = getHospitalDateKey()
  React.useEffect(() => {
    if (isReceptionist) return
    let cancelled = false
    api.getReportsRevenueSummary(today, today)
      .then((summary) => { if (!cancelled) setTodayRevenue(summary) })
      .catch((error: ApiError) => {
        if (!cancelled) toast({ title: "Unable to load today's billing totals", description: error.message, variant: "error" })
      })
    return () => { cancelled = true }
  }, [today, toast, isReceptionist])

  return (
    <div className="flex flex-col gap-4">
      <DashboardPageHeader title="Billing" action={<>
        {isReceptionist && <Button size="sm" variant="outline" onClick={() => navigate("/dashboard/billing/collect")}><Receipt className="h-4 w-4" /> Collect payments</Button>}
        <Button size="sm" onClick={() => setCreateOpen(true)}><Plus className="h-4 w-4" /> New Invoice</Button>
      </>} />

      {!isReceptionist && <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
        <StatCard label="Today's Collected" value={todayRevenue ? formatCurrency(todayRevenue.totalCollected) : "Loading…"} icon={Wallet} tone="success" />
        <StatCard label="Today's Invoiced" value={todayRevenue ? formatCurrency(todayRevenue.totalInvoiced) : "Loading…"} icon={Receipt} tone="primary" />
        <StatCard label="Paid Invoices (All Time)" value={todayRevenue?.allTime.paidInvoices.toString() ?? "Loading…"} icon={Receipt} tone="success" />
        <StatCard label="Partial Invoices (All Time)" value={todayRevenue?.allTime.partialInvoices.toString() ?? "Loading…"} icon={AlertCircle} tone="warning" />
        <StatCard label="Unpaid Invoices (All Time)" value={todayRevenue?.allTime.unpaidInvoices.toString() ?? "Loading…"} icon={AlertCircle} tone="critical" />
        <StatCard label="Ward Charges" value={todayRevenue ? formatCurrency(todayRevenue.allTime.wardCharges) : "Loading…"} icon={BedDouble} tone="primary" />
        <StatCard label="Lab Revenue" value={todayRevenue ? formatCurrency(todayRevenue.allTime.labRevenue) : "Loading…"} icon={FlaskConical} tone="primary" />
        <StatCard label="Pharmacy Revenue" value={todayRevenue ? formatCurrency(todayRevenue.allTime.pharmacyRevenue) : "Loading…"} icon={Pill} tone="primary" />
      </div>}

      {!isReceptionist && <Card>
        <CardHeader><CardTitle>Monthly Revenue Report</CardTitle></CardHeader>
        <CardContent>
          <BarChartWidget data={[
            { label: "Feb", value: 620000 }, { label: "Mar", value: 705000 }, { label: "Apr", value: 588000 },
            { label: "May", value: 742000 }, { label: "Jun", value: 810000 }, { label: "Jul", value: 890000 }, { label: "Aug", value: 210000 },
          ]} />
        </CardContent>
      </Card>}

      <div className="flex flex-col gap-3">
        <FilterBar search={search} onSearchChange={(value) => { setSearch(value); setPage(1) }} searchPlaceholder="Search invoice, patient, or MR number…">
          <FilterSelect label="Status" value={statusFilter} onChange={(value) => { setStatusFilter(value); setPage(1) }} options={[{ value: "all", label: "All statuses" }, { value: "PAID", label: "Paid" }, { value: "PARTIAL", label: "Partial" }, { value: "UNPAID", label: "Unpaid" }, { value: "REFUNDED", label: "Refunded" }, { value: "PARTIALLY_REFUNDED", label: "Partially refunded" }, { value: "VOID", label: "Void" }]} />
          {!isReceptionist && <FilterSelect label="Department" value={departmentFilter} onChange={(value) => { setDepartmentFilter(value); setPage(1) }} options={[
            { value: "all", label: "All departments" },
            ...availableDepartments.map((department) => ({
              value: department,
              label: department === "RECEPTION" ? "Reception" : department === "IPD" ? "IPD" : department[0] + department.slice(1).toLowerCase(),
            })),
          ]} />}
        </FilterBar>
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          <label className="flex flex-col gap-1 text-xs text-[var(--cp-ink-soft)]">
            Date from
            <input aria-label="Date from" type="date" value={dateFrom} max={dateTo || undefined} onChange={(event) => { setDateFrom(event.target.value); setPage(1) }} className="h-9 rounded-md border border-[var(--cp-border)] bg-[var(--cp-surface)] px-3 text-sm text-[var(--cp-ink)]" />
          </label>
          <label className="flex flex-col gap-1 text-xs text-[var(--cp-ink-soft)]">
            Date to
            <input aria-label="Date to" type="date" value={dateTo} min={dateFrom || undefined} onChange={(event) => { setDateTo(event.target.value); setPage(1) }} className="h-9 rounded-md border border-[var(--cp-border)] bg-[var(--cp-surface)] px-3 text-sm text-[var(--cp-ink)]" />
          </label>
        </div>
      </div>

      <DataTable
        rows={filtered}
        pageSize={pageSize}
        getRowKey={(i) => i.id}
        loading={invoiceLoading}
        emptyIcon={Receipt}
        emptyTitle="No invoices found"
        emptyDescription="Invoices will appear here when they are created."
        onRowClick={(i) => navigate(`/dashboard/billing/${i.id}`)}
        rowTone={(i) => toneFor(i.status)}
        columns={[
          { key: "invoiceNumber", header: "Invoice", render: (i) => <span className="cp-tabular text-xs font-medium">{i.invoiceNumber ?? "Invoice"}</span> },
          { key: "department", header: "Department", render: (i) => i.department ?? "Reception" },
          { key: "patient", header: "Patient", render: (i) => <div><p className="font-medium">{i.patientName}</p><p className="cp-tabular text-xs text-[var(--cp-ink-faint)]">{i.mrNumber}</p></div> },
          { key: "date", header: "Date", render: (i) => formatDate(i.date), hideOnMobile: true },
          { key: "total", header: "Total", render: (i) => <span className="cp-tabular font-semibold">{formatCurrency(invoiceTotal(i.lineItems))}</span> },
          { key: "paid", header: "Net collected", render: (i) => <span className="cp-tabular">{formatCurrency(i.payments.reduce((s, p) => s + (p.type === "REFUND" ? -p.amount : p.amount), 0))}</span>, hideOnMobile: true },
          { key: "status", header: "Status", render: (i) => <StatusBadge status={i.status} /> },
        ]}
      />
      {totalInvoices > 0 && (
        <div className="flex items-center justify-between px-1">
          <span className="text-xs text-[var(--cp-ink-soft)]">Page {page} of {totalPages} · {totalInvoices} records</span>
          <div className="flex gap-2">
            <Button variant="outline" size="sm" disabled={page <= 1 || invoiceLoading} onClick={() => setPage((current) => Math.max(1, current - 1))}>Previous</Button>
            <Button variant="outline" size="sm" disabled={page >= totalPages || invoiceLoading} onClick={() => setPage((current) => Math.min(totalPages, current + 1))}>Next</Button>
          </div>
        </div>
      )}

      <CreateInvoiceModal open={createOpen} onClose={() => setCreateOpen(false)} prefillMR={params.get("mr") ?? undefined} appointmentId={params.get("appointmentId") ?? undefined} />
    </div>
  )
}
