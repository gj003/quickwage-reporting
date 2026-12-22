# YTD Reports

Payroll > Reports > YTD Reports, served under `/reports/payroll-ytd` (`src/reports/payroll-ytd/`).
Same permission as the other payroll reports.

They run on the payroll run report engine (`src/reports/payroll-run/`). `PayrollYtdReportService`
subclasses `PayrollRunReportService` with its own five definitions, so filters, finalized-payroll
rules, columns, downloads, saved views and schedules behave as for the payroll run reports.

## Reports

All five need Pay Group, From Year, From Month, To Year and To Month (at most 24 months), and
take the usual org filters, `search` and `column_filters`. A missing filter returns Keka's
message, e.g. "Please select To Year, To Month and click run to view the report".

| Report | Type | One row per | Figures |
|---|---|---|---|
| All Employee Gross YTD Report | `gross-ytd-report` | employee | GROSS TOTAL, then gross per month (`jan_2026`) |
| All Employee PF YTD Report | `pf-ytd-report` | employee | PF Employee / Employer TOTAL, then both per month (`jan_2026_pf_employee`, `jan_2026_pf_employer`) |
| All Employee Salary YTD Report | `salary-ytd-report` | employee | Each earning component (`comp_*`), PF Employee, PF - Employer, Total Income Tax, Details. Also takes Country and several pay groups |
| All Employee TDS YTD Report | `tds-ytd-report` | employee | TOTAL TDS, then TDS per month |
| All Employees Month-on-Month YTD Report | `month-on-month-ytd-report` | employee and month | PAN, UAN, bank details, Payroll Month, Payable Units, Gross Total, components, gross to net |

Every figure comes from finalized payroll in the range: the latest finalized calculation per
employee, pay group, month and run. Amounts are worked out as in the payroll run reports
(`docs/payroll-run-reports.md`).

## Month columns

The month columns depend on the range. Keys are `<mon>_<yyyy>` plus a suffix in the PF report,
and headings are Keka's ("jan 2026", "jan 2026 PF Employee").

- `GET …/{type}/columns` has no range, so it lists the months of the current financial year as
  an example.
- Saved views and schedules may store month keys. A key outside the run's range is skipped.

## Decisions

- **Gross Total** in the Month-on-Month report equals Gross(A), the gross of the month.
- **Details** (Salary YTD) lists the payroll months the row covers, e.g. "Mar 2026, Apr 2026".
  Keka's Details opens a month-wise breakdown, which is what the Month-on-Month report shows.
- **Total Net Pay** keeps the key and label used by the payroll run reports (`total_net_pay`,
  "Total Net Pay"). Keka labels it "Total Net Pay(A-B-C+D+E+F)".
- The Month-on-Month report includes the payroll run report's gross-to-net columns, with PF -
  Employer moved next to PF Employee as in Keka. ESI, PT, LWF, loan and asset recovery are
  hidden by default.
- Downloads are Excel only, as in Keka. All five can be scheduled.

## Tests

- `payroll-ytd-report.service.spec.ts`: catalog, month columns, validation, views and schedules.
- `src/reports/payroll-run/payroll-run-reports.postgres.spec.ts` ("YTD reports"): runs all five
  reports and an Excel download on seeded March and April payroll.
