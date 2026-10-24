# Billing redesign progress

## Baseline

Recorded on 2026-10-24, before billing changes in Prompt 1A. Working branch: `feature/billing-redesign`, created from `fix/schema-sync` at `8489e31` (`fix billing regressions and add evidence tests`).

| Gate | Command | Baseline result |
|---|---|---|
| Backend build | `careplus-backend: npm run build` | PASS (exit 0) |
| Frontend build | `careplus-frontend: npm run build` | PASS (exit 0; Vite reports a chunk-size warning) |
| Frontend lint | `careplus-frontend: npm run lint` | PASS (exit 0; warnings present) |
| Full backend Jest | `careplus-backend: npm test` | PASS — 58 suites passed, 58 total; 396 tests passed, 396 total; 0 snapshots |

## Extra findings

- Baseline frontend lint reports warnings; the baseline gate exits successfully. They are unrelated to Part 1A and will not be changed here.
- The existing worktree contained many unrelated modifications before this prompt. They are being preserved and will not be included in the billing commit.

## Prompt 1A — Setup and verify Part 1A

- Status: DONE
- Date: 2026-10-24
- Commit hash: `09d4c5e` (rules and verification record; this commit)
- Baseline test counts: 58/58 Jest suites passed; 396/396 tests passed. Backend build, frontend build, and frontend lint passed.
- Final gate: backend build PASS; frontend build PASS (Vite chunk-size warning); frontend lint PASS (45 warnings); full backend Jest PASS (58/58 suites, 396/396 tests, 0 snapshots).
- Negative control: with the invoice `FOR UPDATE` row lock temporarily removed, `billing-concurrent-payments.database.test.ts` failed as required: the test accepted $150 against a $100 balance (`Expected: <= 100; Received: 150`). Restored the lock; the test passed three consecutive runs (each 1 suite, 1 test).
- Backend pagination confirmed: `billing.routes.ts` returns `page`, `pageSize`, and `total`; `billing.service.ts` applies `skip`/`take` and runs a matching `count`.

| Item | Test file | Test name | Result |
|---|---|---|---|
| 1 — Payment race | `tests/integration/billing-concurrent-payments.database.test.ts` | `serializes concurrent payments and rejects requests that exceed the remaining balance` | Expected failure without lock ($150 accepted against $100); passed 3/3 runs after lock restoration. |
| 2 — Service discount validation | `tests/integration/billing-part1a-evidence.database.test.ts` | `billingService.create allows discounts equal to subtotal and rejects one paisa over, including line discounts` | PASS: direct service call; line plus invoice discount equal to subtotal accepted, one-paisa-over rejected. |
| 5 — Invoice/payment date attribution | `tests/integration/revenue-summary-date-range.test.ts` | `uses invoice dates for invoiced totals and payment dates for collected totals`; `separates invoice and payment dates when invoices are paid on different days`; `uses payment dates for collected trend and invoice dates for invoiced trend`; `counts actual payment-date collections for Ultrasound, not study fees` | PASS: 4 tests cover yesterday/today/tomorrow attribution and Ultrasound collection totals. |
| 6 — Invoice list pagination | `tests/integration/billing-part1a-evidence.database.test.ts` | `GET /billing/invoices paginates server-side and returns page, pageSize, total for more than 100 invoices` | PASS: seeds 105, asserts page 2, 20 expected rows, and total 105. Backend pagination is implemented in `src/modules/billing/billing.service.ts` and exposed by `src/modules/billing/billing.routes.ts`. |
| 7 — Voided invoice payment history | `tests/integration/billing-part1a-evidence.database.test.ts` | `GET /billing/invoices/:id retains payment rows with reversed=true after voiding` | PASS: detail retains the payment, marks `reversed=true`, and confirms one persisted payment row. |
| 8 — Payment/void authorization matrix | `tests/integration/billing-part1a-evidence.database.test.ts` | `enforces the payment and void 403/allow matrix for invoice source departments` | PASS: own-department payments allowed, cross-department/IPD denials enforced, Receptionist allowed on non-IPD, and void limited to Admin/Billing Manager including Lab; all other roles denied. |

- Focused Part 1A evidence and revenue-date run: 2 suites passed, 8 tests passed.
- Cleanup: `careplus-backend/jest-results.json` absent; Git ignores it via `careplus-backend/.gitignore`.
- No Part 1A code or test repairs were needed; existing evidence passed. No Part 1B work started.
