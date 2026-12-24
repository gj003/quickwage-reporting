# Component Claim Reports

Payroll > Reports > Component Claim Reports, served under `/reports/component-claims`
(`src/reports/component-claim/`). Same permission as the other payroll reports.

## Reports

Keka shows two cards for every reimbursable component. Here they are two report types,
and the component is the `component_id` filter.

| Keka card | Type | Required filters |
|---|---|---|
| Annual `<component>` Claim Report | `annual-component-claim` | `component_id`, `pay_group_ids`, `financial_year` |
| `<component>` | `component-claim` | `component_id`, `pay_group_ids`, `year`, `month` |

Optional on both: employment status, job title, cost center, business unit, department,
location, `search` and `column_filters`. A missing filter returns Keka's message, e.g.
"Please select Pay Group, Financial Year and click run to view the report".

## Routes

| Route | What it does |
|---|---|
| `GET /reports/component-claims` | The cards: two per reimbursable component of the company |
| `GET /reports/component-claims/filters` | Components, pay groups, finalized months, financial years, org options |
| `GET /reports/component-claims/annual-component-claim` | Run the annual statement (paginated) |
| `GET /reports/component-claims/component-claim` | Run the monthly report (paginated) |
| `GET …/{type}/columns` | Every column |
| `POST …/{type}/exports`, `GET …/exports…` | Excel download; in progress + notification when slow |
| `…/views` | Saved views: save, rename, set default, delete |
| `…/schedules`, `…/schedules/options` | Schedules and the Create a Schedule options |

Saved views and schedules store `component_id` in their filters, so one view or
schedule is for one component.

## Where the figures come from

The reports follow HRMS's own reimbursable claims screen
(`payroll-tax-accounting-admin.service.ts`, `reimbursableClaims`):

- **Reimbursable component**: a component that allows claims
  (`allow_employee_level_override`), plus any component that already has claims.
- **Accrued**: the component's line in the employee's finalized payroll calculation for the
  month (prorated amount, else amount). The latest finalized calculation per employee, pay
  group, month and run counts. Drafts and cancelled runs do not.
- **Claimed**: `payroll_salary_component_claim` rows of the month (`run_start_date`, else
  `claim_date`), except rejected and deleted ones.
- **Paid**: approved, partially approved and paid claims (approved amount, else the claim).
- **Pending**: claims still pending.

| Column | Value |
|---|---|
| Total Accrued / Claimed / Paid Amount | Sums for the financial year in the pay group |
| Remaining Balance | Total Accrued − Paid (− taxable − voided, both 0) |
| Regular / Total Accumulated Amount For Month | Accrued in the month |
| Paid Amount For Month, Pending Claim Amount in Month | The month's claims |
| Total Unclaimed Amount | Everything accrued up to the month − everything claimed up to the month |
| Unclaimed Amount Action | "Carry Forward" |

An employee appears when they accrued or claimed the component in the period.

## Gaps and decisions

- **Paid as Taxable Amount, Voided Amount, Arrear Accumulated Amount** are always 0. HRMS has
  no year-end payout or lapse of unclaimed balances, and no per-component arrears.
- **Unclaimed balance carries forward** across financial years, as on HRMS's claims screen.
- **Rejected claims** do not reduce the balance (HRMS's claims screen subtracts every claim).
- **"Paid" means approved.** Approving a claim in HRMS creates a `SALARY_COMPONENT_CLAIM` run
  input, but the payroll engine does not read that input yet, so the claim is not paid
  through a payroll line.
- **Keka's blank cards** (Internship Claim, ROMA …, SPARTAN …) are components whose Keka
  dialog fails. Here every reimbursable component gets both working cards.
- **Downloads are Excel only**, as in Keka.

## Tests

- `component-claim-report.query.spec.ts`, `component-claim-report.service.spec.ts`,
  `dto/component-claim-report.dto.spec.ts`: unit tests.
- `component-claim-reports.postgres.spec.ts`: runs both reports on seeded data in PostgreSQL
  (opt-in, see the file).
