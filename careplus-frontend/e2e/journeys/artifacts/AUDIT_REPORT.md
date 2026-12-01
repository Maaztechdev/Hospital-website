# CarePlus end-to-end journey audit

**Latest attempt (2026-11-14): BLOCKED during role-login preflight.** The current backend source started as PID 13332 at 08:54:16 local time. `GET http://127.0.0.1:4000/health` returned HTTP 200 with `{"success":true,"data":{"status":"ok","database":"ok","timestamp":"2026-11-14T03:54:26.216Z"},"requestId":"7085bb4c-ce48-4e23-9094-cfc4c466e8e8"}`. The user-management screen exists and includes `BILLING_MANAGER`, but the frontend failed to render: Vite reported that `format.ts` does not export `formatStaffDisplayName`; the login page body was blank and had no email/password inputs. No roles could be logged into, no Billing Manager was created, no password was generated, and Journey 1 was not started. Discharge-clearance steps are BLOCKED because provisioning/login through the required UI was unavailable. No database reset, reseed, migration, or data write occurred. Details are in [run.json](journey-a/run.json); the preceding attempt is preserved in [run-2026-11-14-previous-before-billing-manager.json](journey-a/run-2026-11-14-previous-before-billing-manager.json).

**Historical prior attempt:** Earlier source startup attempts failed at gate 1 due to an undefined `appointmentsController.waiveFee` route callback. The backend handler, service behavior, and validator were subsequently restored; that earlier failure is not the status of the latest attempt.

**Run scope:** UI-only Playwright journeys under `careplus-frontend/e2e/journeys`; read-only database reconciliation against `careplus_test`.
**Audit outcome:** Partial. The current attempt reached a healthy backend but could not use the broken frontend login. No schema, migration, seed, or test data was changed in this attempt. Earlier backend waiver restoration is separate from this UI audit. Uncompleted role checks and journey steps remain blocked.

## 1. Environment and testability

- Database name was obtained with a script that printed only `careplus_test`. The audit targeted `careplus_test` on `localhost:5432`; no other database was queried or written.
- Seed state before the corrected journey run was usable: 12 users, 7 patients, 6 departments, 2 doctors, 7 appointments. These are counts from the existing test DB; no reset or reseed was performed in this corrected run.
- Prisma output captured against the test DB:

  ```text
  Environment variables loaded from .env
  Prisma schema loaded from prisma\schema.prisma
  Datasource "db": PostgreSQL database "careplus_test", schema "public" at "localhost:5432"

  90 migrations found in prisma/migrations

  Database schema is up to date!
  ```

- The owner stated that `20261028000000_discharge_workflow` had been applied. The status output reports the schema up to date; it does not enumerate migration names.
- The E2E runner used `4000/5173` because Vite's proxy points to port 4000, not the harness defaults `4100/5180`. The latest source-based rerun failed before the app was available: Express rejected `appointmentsController.waiveFee` as an undefined route callback in [appointments.routes.ts](../../../../careplus-backend/src/modules/appointments/appointments.routes.ts).
- The corrected run did not reset or reseed. It did create test-prefixed patient records through the UI and one public appointment request; see section 8.
- README/START_HERE document Admin, Receptionist, Doctor, Nurse, Lab Technician, and Pharmacist. They do not document Billing Manager or Radiologist/Ultrasound credentials; those role-specific steps were blocked rather than sourcing credentials elsewhere.
- The host's Postgres/Redis process identity/version could not be independently confirmed in this run. Prisma reached `careplus_test`; app startup failed before a fresh full-stack run. No claim is made that the two local Postgres listeners or Redis are isolated to one implementation.
- **Secret-handling deviation:** the test harness loaded the test configuration in-process to target the named test DB; no values were printed. Prisma also emitted the default “Environment variables loaded from .env” status line. This report does not include any environment values.
- Playwright was configured for trace and video. The run was interrupted/restarted and current output contains no retained `.zip` trace or `.webm` video files. Their absence is an evidence gap, not a pass; screenshots below did persist.

## 2. Executive summary

**Readiness score: 18/100.** This score reflects the evidence actually available, not a claim that untested modules work. Public pages and patient registration/duplicate warning rendered; an online request and UI-created patient records were observed. The complete clinical/financial lifecycle was not verified. The current source backend cannot start, and the completed online request did not appear in the receptionist's default “Today” appointments view.

| Area | Score / 100 | Evidence summary |
|---|---:|---|
| Public site | 60 | Home, Departments, Doctors and booking UI rendered; a public booking was created. |
| Reception | 45 | Registration and duplicate-phone warning observed; online request was not visible in the default Today list. |
| OPD / Doctor | 15 | Existing queue pages rendered, but the E2E patients did not reach a verified queue/consultation. |
| Lab | 15 | Lab pages rendered; no E2E lab order existed. |
| Ultrasound | 0 | No documented role credentials and no E2E order. |
| Pharmacy | 10 | Pharmacy page/history was visited; no E2E prescription or dispense. |
| Billing OPD | 5 | Collection UI was visited; no E2E invoice/payment. |
| Billing IPD | 0 | No E2E admission or IPD invoice. |
| Ward / Nursing | 10 | Ward screen rendered but only seeded admission data was visible. |
| OT | 0 | No E2E surgery or verified schedule workflow. |
| Discharge | 0 | No E2E admission/balance to discharge. |
| Print | 0 | No requested journey print output was verified. |
| RBAC | 20 | Sidebar observed; direct-role route result was inconclusive; billing/radiology roles lacked documented credentials. |
| Data integrity | 55 | No E2E invoices/payments/admissions or orphan payments; public appointment remains pending approval. |
| Mobile | 35 | 360px public form rendered; doctor/profile checks did not complete reliably. |

## 3. Journey A — public website booking

| Step | Role | Expected | Actual | Status | Evidence |
|---|---|---|---|---|---|
| 1. Browse home, departments, doctors | Public | Public pages load and can be browsed | All four pages rendered; visible content was present. | PASS | [01 screenshot](journey-a/step-01-home-departments-and-doctors.png) |
| 2. Validate form and keyboard/focus at 360px | Public | Required validation, bad phone/past date rejection, visible keyboard focus | Required validation and focus navigation were observed; 360px layout rendered. A bad phone and past date were also rejected in the later submission step. Focus-ring accessibility was only visually sampled. | PASS | [02 screenshot](journey-a/step-02-booking-form-validation-and-keyboard-access.png) |
| 3. Submit online appointment and test same-slot duplication | Public | Confirmation; duplicate slot rejected | Confirmation displayed for `E2E-A-MWC93VN1 Patient`; date `2026-11-12`. Bad phone was rejected. Same slot disappeared from available slots on revisit, so no duplicate submit was made. | PASS | [03 screenshot](journey-a/step-03-create-online-appointment.png) |
| 4. Reception review of online request | Receptionist | Request visible with patient/doctor/time/source | DB shows a `WEBSITE` / `PENDING_APPROVAL` request for the next day. Receptionist’s default “Today” list showed four same-day appointments and did not show the request; “All” was not selected. | BLOCKED | [04 screenshot](journey-a/step-04-receptionist-sign-in-and-online-booking-review.png) |
| 5. Confirm/check-in, OPD fee and receipt | Receptionist | Check in target, collect fee, print receipt | No target appointment was visible; no action was taken on another patient. | BLOCKED | [05 screenshot](journey-a/step-05-check-in-and-opd-fee-collection.png) |
| 6. Own queue and call next | Doctor | Own-patient queue and correct state transition | E2E-A had no verified queue entry; call-next was not used on another patient. | BLOCKED | [06 screenshot](journey-a/step-06-doctor-queue-ownership-and-call-next.png) |
| 7. Consultation, prescription, lab/US orders | Doctor | Record clinical details, complete, reopen | No E2E-A queue entry; consultation and orders were not created. | BLOCKED | [07 screenshot](journey-a/step-07-consultation-prescription-and-orders.png) |
| 8. Profile tabs and patient summary print | Doctor | Reopen completed visit; summary non-empty | E2E-A profile was not reached through the verified UI workflow; print not executed. | BLOCKED | [08 screenshot](journey-a/step-08-patient-summary-print-and-completed-visit-reopen.png) |
| 9. Lab workflow and lab billing | Lab Technician | Collect, enter/verify results, print report and inspect billing | No E2E-A lab order existed. | BLOCKED | [09 screenshot](journey-a/step-09-lab-sample-results-verification-print-billing.png) |
| 10. Ultrasound, report, print and billing | Radiologist / Ultrasound | Perform, finalize, print and inspect billing | No role credentials documented in README/START_HERE; no other credential source used. | BLOCKED | [10 screenshot](journey-a/step-10-ultrasound-perform-report-finalize-print-and-billing.png) |
| 11. Pharmacy dispense, FEFO, allergy, bill | Pharmacist | Dispense and check stock/allergy/payment/print | No E2E-A prescription existed; no dispense or payment was attempted. | BLOCKED | [11 screenshot](journey-a/step-11-dispense-prescription-fefo-allergy-warning-and-pharmacy-bill.png) |
| 12. Department payments/refund authorization | Receptionist / Admin | Partial payment and refund/void authorization | No E2E-A invoices existed; no payment/refund action was attempted. | BLOCKED | [12 screenshot](journey-a/step-12-department-payment-collection-and-refund-void-authorization.png) |
| 13. Doctor admission, deposit, bed and slip | Doctor | Admit, record linked deposit, verify bed/slip | No E2E-A patient admission was reached. | BLOCKED | [13 screenshot](journey-a/step-13-doctor-admission-deposit-bed-state-and-admission-slip.png) |
| 14. Nursing and ward care | Nurse | Vitals, medicines, notes, rounds, bed-rent rule | No E2E-A admission existed. A role-switch/navigation wait timed out during this check. | BLOCKED | [14 screenshot](journey-a/step-14-ward-nursing-medicine-rounds-and-bed-rent-view.png) |
| 15. OT scheduling/conflicts | Doctor | Future schedule; reject past/conflict; complete surgery | OT view had no visible text/actions in the captured run; no surgery was created. | FAIL | [15 screenshot](journey-a/step-15-ot-scheduling-past-time-rejection-and-conflict-detection.png) |
| 16. Unpaid discharge block and final discharge | Nurse / Billing Manager | Block unpaid balance, clear roles, discharge and print | No E2E-A admission or bill existed; no discharge action was attempted. | BLOCKED | [16 screenshot](journey-a/step-16-discharge-clearance-and-final-ipd-billing.png) |
| 17. All patient-profile tabs | Doctor | Tabs load and match lifecycle | E2E-A profile was not available via a verified in-journey flow. | BLOCKED | [17 screenshot](journey-a/step-17-patient-profile-tabs-and-ui-consistency.png) |
| 18. Notifications/session/RBAC/responsive | Doctor | Relevant notifications, session persistence, forbidden route and responsive screens | Refresh kept the doctor session; notification list was empty. Navigation to `/dashboard/admin` remained at that URL, but access decision/content was not verified. 360px queue and 768px profile view were not reliable enough to certify. | FAIL | [18 screenshot](journey-a/step-18-notifications-session-persistence-responsive-and-cross-role-.png) |
| 19. Admin billing, reports, audit | Admin | Merged department views, reports and audit logs load | Admin sidebar and audit log page rendered; department billing/report route bodies were blank/loading in the captured run. | FAIL | [19 screenshot](journey-a/step-19-admin-audit-logs-reports-merged-department-billing-and-rbac.png) |
| 20. Read-only reconciliation | Admin / read-only DB | Totals, lifecycle rows and audit rows reconcile | Patient and one public appointment found; no invoice, payment, admission, surgery, lab or ultrasound rows. Four patient CREATE audit rows belonged to the four receptionist-created B patients, not E2E-A. | PASS | [20 screenshot](journey-a/step-20-end-of-journey-read-only-reconciliation.png); SQL results in section 5 |

## 4. Journey B — walk-in at reception

The persisted screenshots cover steps 1–16 from a UI run, but no complete Playwright `run.json` survived. Steps 17–19 are not represented by screenshots. Database queries were used only for read-only reconciliation.

| Step | Role | Expected | Actual | Status | Evidence |
|---|---|---|---|---|---|
| 1. Register E2E-B with hypertension/emergency contact | Receptionist | Create patient through UI and record MR | Two independent UI attempts created `MR-2026-000008` and `MR-2026-000011`; screenshot shows age/gender/emergency contact. No E2E appointment was created. | PASS | [01 screenshot](journey-b/step-01-desk-registration-with-chronic-condition-and-emergency-conta.png) |
| 2. Duplicate phone detection | Receptionist | Warning prevents duplicate | Duplicate check reached the existing-patient list; no duplicate record was created by this step. | PASS | [02 screenshot](journey-b/step-02-duplicate-detection-by-phone.png) |
| 3. Book appointment, collect fee, print token/receipt | Receptionist | Same-day appointment and paid/printed receipt | Booking modal opened for the E2E-B patient. Reconciliation found no E2E-B appointment or invoice/payment; booking/payment completion was not demonstrated. | FAIL | [03 screenshot](journey-b/step-03-book-appointment-and-collect-opd-fee.png) |
| 4. Register E2E-B2 walk-in | Receptionist | Register second patient without appointment | Two UI attempts created `MR-2026-000009` and `MR-2026-000012`; no B2 appointment was found. | PASS | [04 screenshot](journey-b/step-04-register-second-same-day-walk-in-without-appointment.png) |
| 5. Queue order, call-next, requeue/no-show | Doctor | B before B2; verify transitions | No appointment rows exist for either B patient, so queue order and transitions cannot be verified. | BLOCKED | [05 screenshot](journey-b/step-05-opd-queue-order-call-next-requeue-and-no-show.png) |
| 6. Consult, repeat summary, prescribe/order tests | Doctor | Complete visit and create orders | No verified B queue entry. | BLOCKED | [06 screenshot](journey-b/step-06-consult-e2e-b-and-create-clinical-orders.png) |
| 7. Lab lifecycle/billing | Lab Technician | Collect, result, verify, print; retain unpaid bill | No B lab orders or invoices. Lab billing screen displayed existing seeded patient invoices, not B records. | BLOCKED | [07 screenshot](journey-b/step-07-lab-collection-results-report-print-and-billing-history.png) |
| 8. Ultrasound lifecycle/billing | Radiologist / Ultrasound | Report, finalize, print, billing | Credentials not documented; no B ultrasound order. | BLOCKED | [08 screenshot](journey-b/step-08-ultrasound-report-and-billing.png) |
| 9. Pharmacy/FEFO/allergy/payment | Pharmacist | Dispense B prescription and reconcile stock | No B prescription or pharmacy sale. | BLOCKED | [09 screenshot](journey-b/step-09-pharmacy-dispense-stock-allergy-and-billing.png) |
| 10. Unpaid lab/partial ultrasound collection | Receptionist | Preserve lab unpaid and ultrasound partial | No B diagnostic invoices existed. | BLOCKED | [10 screenshot](journey-b/step-10-unpaid-lab-and-partial-ultrasound-department-payment.png) |
| 11. Receptionist admission/deposit | Receptionist | Financial/notes admission and linked deposit | No B admission was created. | BLOCKED | [11 screenshot](journey-b/step-11-receptionist-admission-and-deposit-under-expected-stay-cost.png) |
| 12. Ward care, transfer, post-op | Nurse / Doctor | Record ward tasks and transfer | No B admission; screenshot view was loading. | BLOCKED | [12 screenshot](journey-b/step-12-ward-rounds-medicines-bed-transfer-and-post-op-notes.png) |
| 13. OT schedule/start/complete | Doctor | Future/past/conflict tests and complete | No B surgery; screenshot view was loading. | BLOCKED | [13 screenshot](journey-b/step-13-ot-future-past-scheduling-conflict-and-surgery-completion.png) |
| 14. Discharge unpaid block, bypass, clear, complete | Nurse / Billing / Admin | Block unpaid discharge and disallow Admin override | No B admission or balances; screenshot view was loading. | BLOCKED | [14 screenshot](journey-b/step-14-discharge-unpaid-block-role-bypass-clearance-and-completion.png) |
| 15. Cancellation/refund paths | Receptionist / Billing | Cancel before check-in and after payment | No third throwaway appointment was created; cancellation/refund paths were not tested. | BLOCKED | [15 screenshot](journey-b/step-15-third-patient-appointment-cancellation-paths.png) |
| 16. Admin merged billing/reports/audit/notifications | Admin | Compare department totals and relevant notifications | Admin ward view rendered; merged billing totals and target-specific notifications were not established. | FAIL | [16 screenshot](journey-b/step-16-admin-merged-billing-reports-audit-logs-notifications-and-ro.png) |
| 17. Session, RBAC, responsive, print routes | Admin | Verify refresh, forbidden route, 360/768 and print output | No persisted step screenshot or structured result. | BLOCKED | No step-17 screenshot persisted. |
| 18. Billing Manager clearance/no Admin override | Billing Manager / Admin | Verify clearance role and override denial | Billing Manager credentials are absent from README/START_HERE; no B admission/balance exists. | BLOCKED | No step-18 screenshot persisted. |
| 19. Read-only reconciliation | Admin / read-only DB | Reconcile only E2E-B/B2 | Direct SQL reconciliation completed; no invoices/payments/admissions/surgery/diagnostics/ledger rows for the five E2E patients. No per-step screenshot persisted. | BLOCKED | SQL results in section 5 |

## 5. Reconciliation results (read-only `careplus_test`)

The only target-prefixed people found were five patient records:

| MR | Name | Phone | Created through |
|---|---|---|---|
| MR-2026-000008 | E2E-B-MWC8Q2K4 Patient | 03018892276 | Reception UI |
| MR-2026-000009 | E2E-B-MWC8Q2K4 Walkin2 | 03028892276 | Reception UI |
| MR-2026-000010 | E2E-A-MWC93VN1 Patient | 03009536493 | Public booking UI |
| MR-2026-000011 | E2E-B-MWC980QR Patient | 03019729731 | Reception UI |
| MR-2026-000012 | E2E-B-MWC980QR Walkin2 | 03029729731 | Reception UI |

| Check | Result |
|---|---|
| 1. Invoice vs payment vs ledger | **Invoices:** 0; grand total 0.00. **Payments:** 0; amount 0.00. **Patient ledger entries:** 0. Therefore no E2E orphan payment, duplicate deposit, or arithmetic mismatch; this is a zero-activity result, not a verified billing lifecycle. |
| 2. Lab/Pharmacy/Ultrasound totals vs Admin/raw DB | Raw E2E department invoices: 0 in all three departments. Admin UI totals could not be verified; department route screenshots were blank/loading. |
| 3. IPD lines/services vs work done | E2E admissions 0; IPD invoices/lines 0; bed-rent, ward medicine, OT, lab, ultrasound services attributable to E2E patients 0. |
| 4. FEFO stock decrement | E2E dispensing 0; no batches/quantities were decremented for these patients. FEFO could not be verified. |
| 5. Bed/room/OT state | E2E admissions 0 and surgeries 0, so no E2E bed/room/OT state transition occurred. An unrelated seeded admission/occupied bed was visible on the ward screenshot; it was not changed by the corrected run. |
| 6. Lifecycle statuses | E2E-A: one appointment `PENDING_APPROVAL`, source `WEBSITE`, date `2026-11-12`, slot `08:00`. E2E-B/B2: 0 appointments. All five: 0 admissions, surgeries, lab orders and ultrasound orders. |
| 7. Sensitive-action audit rows | Four rows: `CREATE`, module `patients`, entity `Patient`, user role `RECEPTIONIST`—one each for MR-2026-000008, 000009, 000011 and 000012. No E2E payment/refund/discharge/print/admin action rows. Null-user/System behavior was not testable. |

## 6. Cross-cutting telemetry and regressions

- **Console/network:** Journey A telemetry captured console errors for HTTP 400 and HTTP 500. HTTP 400 was the deliberately invalid/past-date slots request; HTTP 500 was `POST /api/v1/auth/login`. Several `/api/v1/events/stream` requests ended with `net::ERR_ABORTED` while role pages changed. No JavaScript `pageerror` was recorded. No request over 3 seconds was recorded.
- **Payloads:** Vite development responses exceeded 1 MB: `react-dom_client.js` 2.82 MB, `react-router-dom.js` 1.42 MB, `framer-motion.js` 1.88 MB, and `lucide-react.js` 4.16 MB. These are dev-server module responses, not a production bundle measurement.
- **Print outputs:** Patient summary, receipt, lab report, ultrasound report, pharmacy bill, admission slip, discharge summary, and IPD bill were not verified. Logo/signature/stamp/image-failure print tests were not run.
- **RBAC visibility:** Doctor sidebar showed My Dashboard, Appointments, Patients, Ward Board, OT, and ultrasound links. Reception sidebar showed Patients, Appointments, OPD Queue, Billing, Collect Payments, Ward Board, and ultrasound links. Admin sidebar showed the administrative modules. Direct route status/content for forbidden roles was inconclusive.
- **Accessibility:** Public booking labels and required-field messages were visible. Tab moved focus to a select; computed outline style was `none`, while the screenshot showed a focus border. Full keyboard-only completion and screen-reader testing were not performed.
- **Known regression checklist:**

| Regression | Result |
|---|---|
| Completed consultation can be reopened | Not testable; no E2E consultation completed. |
| Call-next state transition | Not testable for E2E patients; queue action was withheld when no target was visible. |
| Empty/incorrect print outputs | Not testable; no requested print was completed. |
| All patient profile tabs | Not testable for an E2E patient. |
| Surgery scheduled in the past returns a useful error | Not testable; no surgery scheduled. |
| Session-expiry prompt repeats after dismissal/refresh | Not testable; no prompt was triggered. Refresh retained the doctor session in the captured check. |
| Discharge without an IPD invoice | Not testable; no E2E admission. |
| “Outstanding: 0” with no invoice | E2E patient rows showed `PKR 0` and no invoices; whether this is misleading or a correct zero balance could not be determined without an admission/invoice. |
| `20261028000000_discharge_workflow` | Owner says applied; migration status says schema is up to date. No discharge workflow was executed. |

## 7. Issues and recommended fix order

| ID | Severity | Module | What happened / reproduction | Evidence | Suspected root cause | Suggested fix | Effort |
|---|---|---|---|---|---|---|---|
| CP-01 | High | Backend startup / Appointments | Start the current source server through the journey runner. Express exits with `Route.post() requires a callback function but got a [object Undefined]` while registering the `/:id/waive-fee` route. | Run output; [appointments.routes.ts](../../../../careplus-backend/src/modules/appointments/appointments.routes.ts) | `appointmentsController.waiveFee` is referenced by the route but no matching handler was found in the current controller source. | Restore/export the controller handler or remove/rewire the route consistently, then run backend build and health check. | Small |
| CP-02 | High | Authentication | UI telemetry recorded HTTP 500 from `POST /api/v1/auth/login` during the journey. | Journey A `run.json` telemetry; screenshot [12](journey-a/step-12-department-payment-collection-and-refund-void-authorization.png) | Needs server-side log/response inspection; not enough evidence to assign a cause. | Reproduce once backend starts; capture sanitized server error and add a role-login integration test. | Medium |
| CP-03 | Medium | Public appointments / Reception | E2E-A public request exists as next-day `PENDING_APPROVAL`, but Reception’s default Today view omitted it. | [A-03](journey-a/step-03-create-online-appointment.png), [A-04](journey-a/step-04-receptionist-sign-in-and-online-booking-review.png); read-only DB query | Reception list defaults to Today; test did not switch to All, so it is unclear whether this is discoverability/filter UX or a fetch defect. | Verify All/future-date filters and ensure pending website requests are clearly surfaced. | Small |
| CP-04 | Medium | Appointment workflow / QA | B booking modal opened, but no E2E-B appointment was persisted; fee/receipt and later queue steps could not proceed. | [B-03](journey-b/step-03-book-appointment-and-collect-opd-fee.png); DB reconciliation | UI submission path/selection was not completed; current screenshots do not prove an application defect. | Re-run after CP-01 with robust assertions for selected patient/date/slot and confirmation; retain response status in test logs. | Medium |
| CP-05 | Low | Billing, clinical, discharge, print, OT | These modules did not receive target E2E records, so most requested business rules remain unverified. | Step tables and zero-activity reconciliation | Upstream appointment/consultation/admission chain stopped; missing documented Radiologist and Billing Manager accounts are an additional blocker. | After CP-01/02, seed documented role credentials in the test documentation and run dependent phases with UI-confirmed preconditions. | Large |
| CP-06 | Low | E2E evidence | No retained trace/video files remain, and B has no persisted step 17–19 screenshots or structured log. | `artifacts/test-results` inventory | Test run was interrupted/restarted; Playwright output directory was cleared by subsequent invocation. | Run each journey to completion once, archive trace/video before rerunning, and write `run.json` in `finally`. | Small |

**Recommended order:** CP-01 backend startup → CP-02 login 500 → CP-03 receptionist visibility → CP-04 appointment/queue continuity → CP-05 downstream clinical-to-discharge verification → CP-06 evidence retention.

## 8. Data created; cleanup intentionally not performed

- `MR-2026-000008` — `E2E-B-MWC8Q2K4 Patient`
- `MR-2026-000009` — `E2E-B-MWC8Q2K4 Walkin2`
- `MR-2026-000010` — `E2E-A-MWC93VN1 Patient`; public request is `PENDING_APPROVAL`, `WEBSITE`, 2026-11-12 at 08:00.
- `MR-2026-000011` — `E2E-B-MWC980QR Patient`
- `MR-2026-000012` — `E2E-B-MWC980QR Walkin2`
- E2E invoice numbers: none. Payments/refunds: none. Admissions/surgeries: none. Lab/ultrasound orders and pharmacy sales: none.
- Four patient `CREATE` audit rows exist for the receptionist-created E2E-B/B2 records.

No E2E records were deleted.

## Evidence inventory

- Journey A: 20 per-step screenshots in `artifacts/journey-a/`.
- Journey B: 16 per-step screenshots in `artifacts/journey-b/`; steps 17–19 were not persisted.
- Playwright JSON: Journey A `artifacts/journey-a/run.json`; the JSON includes console/network observations and read-only reconciliation from its completed run.
- Trace/video: not retained in the final artifact directory; see CP-06.
