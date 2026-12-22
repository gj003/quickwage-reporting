# Professional Tax Reports and LWF Statutory Forms

Keka ids 109–112, on the payroll run report engine, with the shared platform: columns
(`{type}/columns`), downloads with in-progress status and a push notification
(`{type}/exports`), saved views (save, rename, default), schedules and `schedules/options`.
Permission: PAYROLL / PAYROLL_REPORTS.

| Report | Route | Formats | Schedule |
|---|---|---|---|
| PT Monthly Statement | `/reports/professional-tax/pt-monthly-statement` | xlsx | yes |
| PT Override Report | `/reports/professional-tax/pt-override-report` | xlsx | yes |
| PT State Wise Report (Form 5) | `/reports/professional-tax/pt-state-wise-report` | xlsx, pdf | yes |
| LWF Contribution Forms | `/reports/lwf-statutory/lwf-contribution-form` (+ `/forms`) | xlsx, pdf | no (as in Keka) |

Dropdowns: `GET /reports/professional-tax/filters` (`ptStates`, `ptEstablishments`) and
`GET /reports/lwf-statutory/filters` (`lwfStates`), each with the pay groups it applies to.
New request filter: `states` (comma-separated state names).

## Data

- PT gross = the month's gross; tax amount = PT deducted (`taxAndStat.effective.pt`).
  Only payslips with PT are listed.
- PT state / establishment: `user_payroll.pt_state` / `pt_establishment_id`, else the pay
  group's PT setting (`type_settings.state` / `establishment_id`), else its PT filing detail
  (establishment); the state falls back to the work location's state.
- PT overrides: `payroll_run_input` PT_OVERRIDE rows of the financial year. Override range =
  run start to run end month; Monthly Regular PT = `details.regular_employee_amount`, else the
  payslip's regular PT; Gross Salary = that month's finalized gross (else the monthly salary).
- PT State Wise: one row per state and establishment (employees, gross, tax); the totals row is
  `summary`. Keka's Actions menu (the state's Form 5) is `actions`: the PT Monthly Statement
  query of that state and establishment.
- LWF: the state is the work location's state, else the pay group's LWF setting state. HRMS has
  no fixed deduction months, so `GET …/lwf-contribution-form/forms?pay_group_ids&year&states`
  lists the months of the year in which LWF was deducted in that state ("LWF contribution form
  for the month of June"), each with the filters that run or download that month's form
  (employee, employer and total contribution per employee).
