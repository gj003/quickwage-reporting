# ESI Statutory Forms

Payroll > Reports > ESI Statutory Forms (Keka ids 104–108), under `/reports/esi-statutory`, on
the payroll run report engine, with the shared platform: columns (`{type}/columns`), downloads
with in-progress status and a push notification (`{type}/exports`), saved views (save, rename,
default), schedules and `schedules/options`.

Permission: PAYROLL / PAYROLL_REPORTS. Dropdowns: `GET /reports/esi-statutory/filters`
(pay groups, payroll months, financial years, `esiEstablishments`, `payrollTabs`, org
dimensions). New request filter: `establishment_id` (Keka's "Establishment ID").

| Report | Route | Keka screen | Formats | Schedule |
|---|---|---|---|---|
| Contribution Register (Form 5) | `contribution-register-form-5` | file | pdf, xlsx | no |
| ESI Monthly Return (Electronic) | `esi-monthly-return-electronic` | grid (Consolidated / Regular / Off-Cycle via `payroll_tab`) | xlsx, pdf | yes |
| ESI Monthly Statement | `esi-monthly-statement` | grid + totals | xlsx | yes |
| ESI Overrides | `esi-overrides` | grid | xlsx, pdf | yes |
| ESI Summary Report | `esi-summary-report` | grid | xlsx, pdf | yes |

Required filters follow Keka: Pay Group, Year, Month, Establishment ID (ESI Overrides:
Financial Year instead of Year / Month).

## Data

- Shares: the ESI actually deducted in finalized payroll (`taxAndStat.effective.esiEmployee` /
  `esiEmployer`); ESI gross / total wages = the month's gross; pay days = payable days.
- Insurance (IP) number: `user_payroll.esi_number`.
- Establishment of an employee: `user_payroll.employer_esi_number`, else the pay group's ESI
  setting `type_settings.establishment_id`, else its ESI `payroll_statutory_filing_detail`
  (establishment id, else registration number).
- Monthly Return lists everyone of the month with ESI, an ESI number or ESI eligibility.
  Reason for zero working days: "Left Service" (with the last working day) when the employee's
  approved exit falls in the month, "Without Reason" when there are no pay days.
- Overrides: `payroll_run_input` ESI_OVERRIDE rows of the financial year, with the month's
  finalized gross and regular ESI (`taxAndStat.regular`). Keka's unlabelled column is
  "Override Month".
- Form 5: average daily wages = gross / days paid; "within insurance ceiling" = gross ≤ ₹21,000.

## Gaps

- Dispensary is empty: HRMS does not record it.
- Form 5 is for the selected month (not a half-year contribution period), as a table in the PDF.
