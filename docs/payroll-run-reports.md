# Payroll Run Reports

Payroll > Reports > **Payroll Run Reports** (Keka's second payroll category). Code:
`src/reports/payroll-run/`. Module code `PAYROLL_RUN`, routes under `/reports/payroll-run`,
permission `PAYROLL` / `PAYROLL_REPORTS` (the same as the other payroll reports).

Every figure comes from **finalized payroll**: `payroll_employee_calculations` with status
`FINALIZED` (Keka: "any finalized payroll month"). When a run was recalculated, the latest
finalized calculation per employee, pay group, month and run is used. Runs that were cancelled
are ignored.

## Routes

| Route | What it does |
|---|---|
| `GET /reports/payroll-run` | Catalog: all 27 reports with filters, required filters, columns, formats, `schedulable`, `output` (grid or file in Keka) and `available` |
| `GET /reports/payroll-run/filters` | Dropdowns: countries, pay groups, finalized payroll months per pay group (Year / Month), financial years, bonus types and cycles, date presets, org dimensions |
| `GET /reports/payroll-run/{type}` | Run a report: one page of rows, plus `columns` (headings for the chosen months, e.g. "Gross Pay-Mar 2026"). Head Count also returns `summary` |
| `GET /reports/payroll-run/{type}/columns` | Every column, including the company's earning components (`comp_*`), with `default_visible` |
| `POST /reports/payroll-run/{type}/exports` | Download: finished file, or `PROCESSING` with an inbox/push notification when ready |
| `/reports/payroll-run/exports…`, `/views…`, `/schedules…` | Shared platform: export jobs, saved views (save, rename, default, delete), schedules (options, recipients, logs) |

Months are sent as `year=2026&month=APR` (JAN…DEC), as in the Keka dropdowns. Comparison reports
use `year_one/month_one/year_two/month_two` (month two must be after month one). The Cost Report
uses `from_year/from_month/to_year/to_month` (up to 24 months). Pay groups are `pay_group_ids`
(comma-separated). A missing required filter returns 400 with Keka's text, e.g.
"Please select Pay Group, Year, Month and click run to view the report" (file-only reports:
"… and click Run to download the report").

## Reports

| Report (`type`) | Required filters | Source | Formats | Schedulable |
|---|---|---|---|---|
| Annual Cost Report (`annual-cost-report`) | Pay Group, Financial Year | Finalized payroll of the year, per employee | xlsx | yes |
| Monthly Arrear Report (`arrear-report`) | Pay Group, Year, Month | LOP reversal lines (`LOP_REVERSAL_*`) | xlsx | yes |
| Employee Component Compare (`employee-component-compare`) | Pay Group, Year/Month One, Year/Month Two | Two months per employee | xlsx | yes |
| Deductions and Contributions Reconciliation (`contribution-deduction-reconciliation`) | same | Statutory, tax and deductions by component | xlsx | yes |
| Cost Report (`cost-report`) | Pay Group, From/To Year and Month | Month range per employee | xlsx | no |
| Earned Bonus Report (`earned-bonus-report`) | Pay Group, Bonus, Bonus Cycle | `employee_bonus` | xlsx | yes |
| Employee Payroll Status (`employee-payroll-status`) | Pay Group, Year, Month | Latest calculation of the month, any status | xlsx, pdf | yes |
| Employee Monthly Reconciliation (`employee-reconciliation-report`) | Pay Group, Year, Month | Employees processed this month vs last | xlsx | yes |
| Gratuity Report (`gratuity-report`) | Pay Group, Year, Month | F&F settlements with `FNF_GRATUITY` | xlsx | no |
| Gross Component Reconciliation (`gross-component-reconciliation`) | Pay Group, Year/Month One, Year/Month Two | Earnings by component | xlsx | yes |
| Group Wise Actuals Summary (`group-wise-actuals-summary`) | Pay Group, Year, Month | Month's payroll with bank and statutory numbers | xlsx | yes |
| Head Count Monthly Report (`head-count-monthly-report`) | Pay Group, Year, Month | Processed this month vs last | xlsx | yes |
| Leave Encashment Report (`leave-encashment-report`) | Pay Group, Date Range | F&F settlements with `FNF_LEAVE_ENCASHMENT` | xlsx | no |
| Monthly Batch Payment (`monthly-batch-payment`) | Pay Group, Year, Month | `payroll_payment_batches` / `_employees` | xlsx | no |
| Monthly Component Break Up (Pay Register) (`monthly-component-break-up`) | Pay Group, Year, Month | Month's payroll | xlsx | yes |
| Monthly Component Break Up And Financial Details (`monthly-component-break-up-financial-details`) | Pay Group, Year, Month | + UAN, payment mode, bank | xlsx | no |
| Monthly Cost Report (`monthly-cost-report`) | Pay Group, Year, Month | + employer cost | xlsx | yes |
| One Time Deductions (`one-time-deductions-report`) | Pay Group, Year, Month | `ADHOC_DEDUCTION_*` lines + run input comment | xlsx | yes |
| One Time Payments (`one-time-payments-report`) | Pay Group, Year, Month | `ADHOC_PAYMENT_*` lines + run input comment | xlsx | yes |
| Overtime Payments (`overtime-payments-report`) | Pay Group, Year, Month | Overtime in the calculation + `OVERTIME_ADJUSTMENT` input | xlsx | yes |
| Salary Journal Voucher (`payroll-journal-voucher`) | Pay Group, Year, Month | Month's payroll by section and component | xlsx | yes |
| Exits Payroll Status (`payroll-status-exited-employees`) | Pay Group, Year, Month | Approved/completed exits with last working day in the month | xlsx, pdf | yes |
| New Joinee Payroll Status (`payroll-status-new-joinees`) | Pay Group, Year, Month | Date of joining in the month | xlsx, pdf | yes |
| Shift Allowance Payments (`shift-allowance-payments-report`) | Pay Group, Year, Month | `SHIFT_ALLOWANCE_ADJUSTMENT` inputs of a finalized month | xlsx | yes |

Optional filters on most reports: Employment Status, Job Title, Cost Center, Business Unit,
Department, Location, search (employee number or name) and column filters. Country is offered
where Keka shows it. The exact list per report is in the catalog.

Column lists per report are returned by `GET /reports/payroll-run/{type}/columns` and documented
in Swagger (row DTOs).

### Not available (listed, return 501)

| Report | Why |
|---|---|
| Air Ticket Advance Accrual Report | HRMS has no air ticket policies, eligibility or accruals |
| Gratuity Monthly Accrual Liability Report | HRMS does not accrue gratuity monthly; it is only calculated in the full and final settlement |
| Gratuity Excluding LOP Report | HRMS's gratuity uses full service; there is no LOP-excluded figure |

Keka also shows a second "Monthly Component Break Up And Financial Details" card that opens an
empty dialog; it is the same report and is not listed twice.

## How amounts are worked out

From each finalized calculation (`gross_earnings`, `total_deductions`, `net_pay`,
`employer_contributions`, `component_breakup`, `calculation_json`):

| Column | Value |
|---|---|
| Component columns (`comp_*`) | Earnings lines matched to the company's earning components by code or name |
| Other Earnings (hidden) | Earnings lines that match no company component |
| One Time Payments / One Time Deductions | `ADHOC_PAYMENT_*` / `ADHOC_DEDUCTION_*` lines |
| Arrears | `LOP_REVERSAL_*` lines (HRMS pays arrears only as LOP reversals) |
| Gross(A) | `gross_earnings` |
| PF Employee, ESI Employee, Professional Tax, LWF Employee | `calculation_json.taxAndStat.effective` |
| Total Contributions(B) | Employee PF + ESI + PT + LWF |
| Total Income Tax | `taxAndStat.tax` (TDS withheld in the month) |
| Total Deductions(C) | `total_deductions` − B (income tax, one-time deductions, loan and asset recoveries, attendance penalties) |
| Bonus, Overtime | `bonus_payout`, `overtime_earning` |
| Cash Advance(D), Settlement Against Advance(E) | Always 0: HRMS payroll does not pay or settle advances |
| Total Reimbursements(F) | Expense + travel + other reimbursements |
| Total Net Pay | `net_pay` (= A + bonus + overtime + F − B − C) |
| PF / ESI / LWF − Employer | `taxAndStat.effective` employer shares |
| Total Outside Component(G) | Employer contributions + bonus + overtime + F |
| Total Cost | A + G |
| Payable Units, LOP Days, LOP Reversal Days | `calculation_json.attendance` |
| Remuneration Amount | Annual CTC used for the run ÷ 12 |

Payroll Type is "Regular", "Off Cycle" (off-cycle run) or "Full & Final Settlement". Monthly
reports show one row per run; cost reports over a period show one row per employee.

Payroll Status labels: FINALIZED = Executed, CALCULATED = Processed (not finalized), SKIPPED,
ON_HOLD, VOIDED, ERROR, ROLLED_BACK; no calculation = Not Processed. Reason comes from the
calculation (`error_message`, or the reason code in words).

## Data gaps and decisions to review

- **Columns HRMS does not compute are left out**: PF − Other Charges, Arrear PF and the other
  per-component arrear splits (Arrear Basic…), Arrear LOP Days, Education Cess and Surcharge as
  separate monthly lines (HRMS stores only the withheld TDS per month).
- **Sub Department** is "Not Available" (HRMS has none).
- **Earned Bonus**: HRMS has no bonus accrual. The report sums the bonuses of the type due
  (`payout_due_on`, else paid or created date) in the cycle: Total Accrued = all of them, Amount
  Paid = those marked PAID, Payment Status Paid / Partially Paid / Pending. Cancelled and rejected
  bonuses are excluded. Keka's "Actions / View Details" column is UI-only and not included.
- **Gratuity and leave encashment** exist only in full and final settlements, so these reports
  list settlements finalized in the period. Payment Status is Paid when the employee is in a
  payment batch marked paid. Leave Type and No. of days come from the settlement records when
  HRMS stored them; Leave Encashment Policy is "Not Available".
- **Shift allowance**: HRMS does not calculate shift allowance; the report lists the adjustments
  entered for a finalized month (Calculated Amount 0), as HRMS's own payroll screen does.
- **Employee Monthly Reconciliation** keeps Keka's nine lines, worked out from who was processed
  in the month and the month before, dates of joining and exit dates.
- Total Net Pay includes bonus and overtime (HRMS pays them in the run), so it is labelled
  "Total Net Pay" rather than Keka's "(A-B-C+D+E+F)".

## Tests

```bash
npx vitest run src/reports/payroll-run
REPORTING_POSTGRES_TESTS=1 REPORTING_TEST_DATABASE_URL=postgres://…/<db with "test"> \
  npx vitest run src/reports/payroll-run/payroll-run-reports.postgres.spec.ts
```

The PostgreSQL test builds the full schema and runs every report on seeded March/April payroll
(regular, F&F, on-hold, a superseded calculation and another company's data).
