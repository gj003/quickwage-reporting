# Income Tax Reports and Audit Reports

Two report modules on the payroll run report engine (`src/reports/income-tax/`). They use the
same permission as the other payroll reports.

| Module | Path | Code |
|---|---|---|
| Income Tax Reports | `/reports/income-tax` | `INCOME_TAX` |
| Audit Reports | `/reports/payroll-audit` | `PAYROLL_AUDIT` |

Both get the usual routes: catalog, `filters`, one run route per report, `{type}/columns`,
downloads (in progress + notification), saved views (save, rename, default) and schedules.

## Where the data comes from

| Source (HRMS) | Used for |
|---|---|
| `employee_finance_declarations` (financial year "2026-27") | Declarations, proofs, rent and landlords, home loan lenders, previous employment, other income, regime choice |
| Finalized payroll of the year: `taxAndStat.incomeTax` and `taxAndStat.tax` | Tax computation (regime, projected annual gross, taxable income, annual tax, standard deduction, Chapter VI-A, rebate, surcharge, cess) and TDS withheld |
| `payroll_run_input` with section `TDS_OVERRIDE` | TDS Overrides |
| `employee_perk` | Perquisites taxable income |
| `payment_info_audit_log`, `statutory_info_audit_log`, `identity_info_audit_log` | Employee Finance Audit Report |

Declarations are read the way HRMS's tax engine reads them. Drafts are ignored. Rejected and
cancelled rows don't count. "Approved" is the approved amount, which is 0 until approved.

The tax regime is the employee's choice for the year. If they haven't chosen, it comes from the
payroll snapshot. If neither exists, it is HRMS's default, the new regime.

## Reports

| Report | Type | Required | Rows |
|---|---|---|---|
| Annual HRA Reports | `annual-hra-report` | Pay Group, Financial Year | employee |
| Annual Income Tax Detailed Report | `annual-income-tax-detailed-report` | Pay Group, Financial Year | employee |
| Annual Income Tax Report | `annual-income-tax-report` | Pay Group, Financial Year | employee |
| Investment Declaration Breakup Report | `investment-declaration-breakup-report` | Pay Group, Financial Year | employee |
| Investment Declaration Detailed Report | `investment-declaration-detailed-report` | Pay Group, Financial Year | employee |
| Investment Declaration Summary Report | `investment-declaration-summary-report` | Pay Group, Financial Year | employee |
| Lender Details Report | `lender-details-report` | Pay Group, Financial Year | home loan declaration with a lender |
| Monthly Income Tax Statement | `monthly-income-tax-statement` | Pay Group, Year, Month | finalized payroll of the month (+ TOTAL tiles in `summary`) |
| Previous Employment Report | `previous-employment-report` | Pay Group, Financial Year (Year / Month optional) | month of previous employer income |
| Proof Submission Report | `proof-submission-report` | Pay Group, Financial Year (`proof_submission_status` optional) | employee |
| Rent Paid & Landlord Details | `rent-paid-landlord-details` | Pay Group, Financial Year | rented house declaration |
| TDS Overrides | `tds-overrides` | Pay Group, Financial Year | TDS override |
| Employee Finance Audit Report | `employee-finance-audit-report` | `legal_entity_ids`, Date Range | changed field |

The employee reports list everyone with finalized payroll in the pay group in the year. They
also list employees currently in the pay group who were employed during the year.

### Not available (catalog `available: false`, 501 when run)

- **Tax On Interest free or Concessional Loan Perquisite:** HRMS has no employer loans with a
  category and interest rate, and no loan perquisite value.
- **Tax On Perk/Perquisites:** HRMS records perk amounts but not the tax with and without each
  perk.
- **Tax Surge Report:** HRMS keeps one tax figure per month, not the tax without the bonus or
  ad-hoc payment.

## Figures and decisions

- **HRA exempted:** HRMS's rule applied to the HRA and basic (+ DA) actually paid in the year,
  for the rented months. It is the least of: HRA; rent − 10% of basic; 50% of basic (Delhi,
  Mumbai, Kolkata, Chennai) or 40% elsewhere. It is 0 in the new regime.
- **Actual Salary:** gross paid in the year. **Projected Salary:** HRMS's projected annual gross
  minus actual.
- **Earnings from Previous Employer:** the previous employment declaration.
- **Taxable income, tax, rebate, surcharge, cess and liability:** taken from HRMS's latest
  payroll tax snapshot of the year.
- **Tax on taxable income** = liability − cess − surcharge + rebate.
- **Paid** is the TDS withheld in the year. Income tax, cess and surcharge paid split that amount
  in proportion to the liability.
- **Section 16:** standard deduction, plus professional tax in the old regime.
- **Section 24:** approved home loan interest, capped at 2 lakh, old regime only.
- **Group 1.5 lakh:** approved 80C / 80CCC / 80CCD(1), capped at 1.5 lakh, old regime only.
  **Other tax exemptions** = Chapter VI-A − that.
- **Always 0:** employer share, non-monetary perquisites, other deductions, outside-payroll
  bonus and overtime, relief on surcharge, and TDS on perk. HRMS gross already excludes
  employer contributions and pays bonus and overtime through payroll.
- **No tax computation:** the tax columns are empty and Error Message says why ("No finalized
  payroll in the financial year." or "Income tax was not calculated …").
- **Monthly Income Tax Statement:** the month's TDS split into raw tax, surcharge and cess in the
  same proportions as the annual liability.
- **Proof Submission:**
  - declarations made = pending or approved claims;
  - proofs required = declarations made;
  - status is Completed when every one has a proof (also when nothing was declared).
  - Keka shows "Sub Department" twice. Here they are Department and Sub Department.
- **Previous Employment:**
  - Income Source is "Previous Employer";
  - No Of Pay Days is empty, because HRMS doesn't record it;
  - Net Pay = gross − PF − ESI − LWF − PT − income tax.
- **Declaration Breakup:** shows the year's earnings by component, as Keka's column list does,
  plus the claim totals.
- **Finance Audit:**
  - the legal entity is the employee's pay group legal entity, else their business unit's;
  - Activity is "Payment Information", or the statutory / identity activity type;
  - it can't be scheduled, as in Keka.

## Tests

- `income-tax-report.service.spec.ts`: catalog, required filters, regime and claim rules, HRA
  exemption, saved views and schedules.
- `payroll-run-reports.postgres.spec.ts` ("Income tax and audit reports"): every report on
  seeded declarations, payroll tax snapshots, TDS overrides and audit logs, plus an Excel
  download.
