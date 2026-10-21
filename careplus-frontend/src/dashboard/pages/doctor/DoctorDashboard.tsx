import { useEffect } from "react"
import { useNavigate, useSearchParams } from "react-router-dom"
import { Users, Hourglass, CheckCircle2, FlaskConical, CalendarClock, Stethoscope } from "lucide-react"
import { StatCard } from "@/dashboard/components/StatCard"
import { DataTable } from "@/dashboard/components/DataTable"
import { StatusBadge, toneFor } from "@/dashboard/components/StatusBadge"
import { DashboardPageHeader } from "@/dashboard/components/Layout"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { useDashboard } from "@/dashboard/store/DashboardContext"
import { getHospitalDateKey } from "@/dashboard/lib/format"
import { api, type ApiError } from "@/lib/api"
import { useToast } from "@/hooks/use-toast"

export default function DoctorDashboard() {
  const { appointments, labOrders, currentUser, doctors, refreshAppointments, dispatch } = useDashboard()
  const { toast } = useToast()
  const navigate = useNavigate()
  const [params] = useSearchParams()
  const prefillMR = params.get("mr")

  useEffect(() => {
    void refreshAppointments()
    const interval = window.setInterval(() => { void refreshAppointments() }, 15_000)
    return () => window.clearInterval(interval)
  }, [refreshAppointments])

  const ownDoctor = doctors.find((d) => d.userId === currentUser?.id)

  async function handleCallNext() {
    try {
      if (!ownDoctor) {
        toast({ title: "No doctor profile", description: "You do not have a linked doctor profile.", variant: "error" })
        return
      }
      const nextAppt = await api.callNext(ownDoctor.id)
      dispatch({ type: "UPDATE_APPOINTMENT_STATUS", id: nextAppt.id, status: "Waiting" })
      void refreshAppointments()
      navigate(`/dashboard/doctor/consultation/${nextAppt.id}?mr=${nextAppt.patient?.mrNumber ?? ""}`)
    } catch (error) {
      toast({ title: "No patients waiting", description: (error as ApiError).message ?? "Unable to call next patient.", variant: "info" })
    }
  }

  const today = getHospitalDateKey()
  const todays = appointments.filter((a) => a.date === today)
  const waiting = todays.filter((a) => a.status === "Waiting")
  const completed = todays.filter((a) => a.status === "Done")
  const pendingLabs = labOrders.filter((l) => l.status !== "Verified")
  const followUpReminders = appointments.filter((appointment) => appointment.type === "Follow-up" && appointment.date >= today).length

  async function handleRequeue(a: typeof todays[number]) {
    try {
      await api.requeue(a.id)
      dispatch({ type: "UPDATE_APPOINTMENT_STATUS", id: a.id, status: "Confirmed" })
      void refreshAppointments()
      toast({ title: "Patient requeued", description: `${a.patientName} returned to confirmed queue.`, variant: "info" })
    } catch (error) {
      toast({ title: "Unable to requeue", description: (error as ApiError).message, variant: "error" })
    }
  }

  async function handleNoShow(a: typeof todays[number]) {
    try {
      await api.markAppointmentNoShow(a.id)
      dispatch({ type: "UPDATE_APPOINTMENT_STATUS", id: a.id, status: "No-show" })
      void refreshAppointments()
      toast({ title: "Marked No-show", description: `${a.patientName} marked as no-show.`, variant: "info" })
    } catch (error) {
      toast({ title: "Unable to mark no-show", description: (error as ApiError).message, variant: "error" })
    }
  }

  return (
    <div className="flex flex-col gap-6">
      <DashboardPageHeader
        title={`Welcome back, ${currentUser?.name ?? "Doctor"}`}
        action={
          <button
            onClick={handleCallNext}
            className="flex items-center gap-1.5 rounded-xl bg-[var(--cp-primary)] px-3.5 py-2 text-xs font-semibold text-white shadow-sm hover:bg-[var(--cp-primary-dark)]"
          >
            <Stethoscope className="h-4 w-4" />
            Call next patient
          </button>
        }
      />

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
        <StatCard label="Today's Patients" value={todays.length.toString()} icon={Users} tone="primary" />
        <StatCard label="Waiting" value={waiting.length.toString()} icon={Hourglass} tone="warning" />
        <StatCard label="Completed" value={completed.length.toString()} icon={CheckCircle2} tone="success" />
        <StatCard label="Pending Lab Results" value={pendingLabs.length.toString()} icon={FlaskConical} tone="warning" />
        <StatCard label="Follow-up Reminders" value={followUpReminders.toString()} icon={CalendarClock} tone="primary" />
      </div>

      {prefillMR && (
        <Card className="border-[var(--cp-primary)] bg-[var(--cp-primary-light)]">
          <CardContent className="flex flex-wrap items-center justify-between gap-3 p-4">
            <p className="text-sm font-medium text-[var(--cp-primary)]">Start a new consultation for {prefillMR}?</p>
            <button onClick={() => navigate(`/dashboard/doctor/consultation/new?mr=${prefillMR}`)} className="rounded-lg bg-[var(--cp-primary)] px-3 py-1.5 text-xs font-semibold text-white">Open Consultation</button>
          </CardContent>
        </Card>
      )}

      <Card>
        <CardHeader><CardTitle>Today's Queue</CardTitle></CardHeader>
        <CardContent className="px-4 pb-4 sm:px-6">
          <DataTable
            rows={todays}
            getRowKey={(a) => a.id}
            emptyIcon={Stethoscope}
            emptyTitle="No patients today"
            rowTone={(a) => toneFor(a.status)}
            onRowClick={(a) => navigate(`/dashboard/doctor/consultation/${a.id}?mr=${a.mrNumber}`)}
            columns={[
              { key: "token", header: "Token", render: (a) => <span className="cp-tabular font-semibold">#{a.token}</span> },
              { key: "patient", header: "Patient", render: (a) => <div><p className="font-medium">{a.patientName}</p><p className="cp-tabular text-xs text-[var(--cp-ink-faint)]">{a.mrNumber}</p></div> },
              { key: "doctor", header: "Doctor", render: (a) => a.doctorName, hideOnMobile: true },
              { key: "time", header: "Time", render: (a) => a.time },
              { key: "status", header: "Status", render: (a) => <StatusBadge status={a.status} /> },
              {
                key: "action", header: "Action", render: (a) => (
                  <div className="flex items-center gap-1.5" onClick={(e) => e.stopPropagation()}>
                    <button
                      onClick={() => navigate(`/dashboard/doctor/consultation/${a.id}?mr=${a.mrNumber}`)}
                      className="rounded-lg border border-[var(--cp-border)] px-2.5 py-1 text-xs font-semibold text-[var(--cp-primary)] hover:bg-[var(--cp-primary-light)]"
                    >
                      Consult
                    </button>
                    {a.status === "Waiting" && (
                      <>
                        <button
                          onClick={() => void handleRequeue(a)}
                          className="rounded-lg border border-[var(--cp-border)] px-2 py-1 text-xs font-semibold text-[var(--cp-ink-soft)] hover:bg-[var(--cp-bg)]"
                          title="Requeue patient"
                        >
                          Requeue
                        </button>
                        <button
                          onClick={() => void handleNoShow(a)}
                          className="rounded-lg border border-[var(--cp-border)] px-2 py-1 text-xs font-semibold text-[var(--cp-critical)] hover:bg-[var(--cp-critical-light)]"
                          title="Mark no-show"
                        >
                          No-show
                        </button>
                      </>
                    )}
                  </div>
                ),
              },
            ]}
          />
        </CardContent>
      </Card>
    </div>
  )
}
