# GCC Statutory Contributions, Loan and Full and Final Settlement Reports

Payroll > Reports (Keka ids 113–119), on the payroll run report engine with the shared
platform: columns (`{type}/columns`), downloads with in-progress status and a push
notification (`{type}/exports`), saved views (save, rename, default), schedules and
`schedules/options`. Permission: PAYROLL / PAYROLL_REPORTS. Every report is Excel only, as in
Keka.

| Category | Base path | Report | Route | Required | Schedule |
|---|---|---|---|---|---|
| Statutory Contribution Reports (GCC) | `/reports/gcc-statutory` | DEWS Contribution Report | `dews-contribution-report` | Pay Group, Year, Month | no |
| | | Monthly Contribution Report (Monthly Social Insurance Report) | `monthly-contribution-report` | Pay Group, Year, Month | no |
| Loan Reports | `/reports/loans` | Loan Request Report | `loan-request-report` | Date Range | yes |
| | | Loan Status Report | `loan-status-report` | Date Range | yes |
| | | Monthly Loan EMI Report | `monthly-loan-emi-report` | Pay Group, Year, Month | yes |
| | | Outstanding Loan Report | `outstanding-loan-report` | none | yes |
| Full and Final Settlement | `/reports/full-final-settlement` | Employee Full and Final Settlement Report | `employee-full-final-settlement-report` | Pay Group, Date Range | yes |

Keka has no email / schedule menu on the GCC reports, so they are not schedulable here either.
Outstanding Loan's "Category" column is off by default (Customise Columns), as in Keka.

Dropdowns: `GET {base path}/filters`. Loans add `loanCategories` and `datePresets`. New request
filter: `loan_categories` (comma separated, Keka's "Loan Category").

## Data

### GCC statutory contributions

- DEWS: employees of the month's finalized payslips who are `user_payroll.dews_covered` or have
  a `DEWS_EMPLOYER` / `DEWS_EMPLOYEE` payslip line. The amounts are those lines; the percent is
  of the month's Basic (`BASIC` / `BASIC_SALARY` line).
- Employer ID: the pay group's DEWS `payroll_statutory_filing_detail` (registration number, else
  establishment id). Member type is `1`. The contribution due date is the 1st of the month.
- Name parts, gender, nationality, email, phone and address come from `user_info`, `user` and
  the default `hrms_address`. IDs come from `employee_identity_document` by `photo_id_type`:
  - National ID 1: Emirates ID, national / civil ID, Iqama, QID, CPR or resident ID.
  - National ID 2: the passport.
  - Visa number: the visa or work permit.
- Social insurance: employees of pay groups with an enabled `SOCIAL_INSURANCE` contribution
  setting.
  - Each share is its payslip line (`SOCIAL_INSURANCE_EMPLOYEE`, `SI_EMPLOYER`, `GOSI_…`,
    `PASI_…`, …).
  - Without a line, the share is the setting rate (`contribution_rate` / `employer_rate`) on the
    insured wage. The insured wage is the `wage_base_component` lines (else gross), capped at
    `wage_limit_amount`.
  - Insurance number: the social insurance ID document, else the national ID.

### Loans

- HRMS keeps loans as a ledger (`loan`, filled by an external integration):
  - Each WITHDRAWAL is a loan, disbursed when it is made.
  - REPAYMENTs pay back the employee's oldest loans first. This gives the same outstanding
    balance that HRMS's full and final settlement recovers.
- Loan Request and Loan Status list the loans released in the Date Range. Status is Active
  while a balance is left, else Closed. Outstanding = amount − repaid.
- Monthly Loan EMI lists the `loan_recovery` of the month's finalized payslips, with the
  employee's loans released by the end of the month. Payment mode is "Payroll".
- Outstanding Loan lists loans with a balance left: repaid and outstanding amounts.
- Pay group is the employee's current pay group.

### Full and final settlement

- One row per HRMS settlement review (`ff_settlement_review`) whose last working day is in the
  Date Range. The pay group is that of the review's source payroll run.
- Exit details come from the employee's latest exit request (approved / exited first):
  - Exit Type: Resignation / Termination.
  - Reason, note, notice date, Ok to Rehire and comments (discussion summary).
  - Exit status.
- From the review snapshot:
  - Pay days: `base_calculation.attendance.payable_days`.
  - LOP days: the LEAVE section's final LOP, else attendance LOP days.
  - Leave encashment days: the `encash:*` selections.
- Net Amount = credits − debits when positive; Net Recovery = debits − credits when positive.
- Settlement status is the review status (Draft / In Review / Finalized). The settlement date
  is the snapshot's `finalized_on`, else the last update of a finalized review. Pay action is
  the snapshot mode.
- PAN, UAN, PF and ESI numbers come from the same sources as the payroll run reports.

## Gaps

- Currency filter (Loans): not offered. The ledger has no currency.
- HRMS has no loan requests, approvals, categories, interest or EMI schedule:
  - Every loan is "Salary Advance", interest free.
  - Expected month, EMI start, repayment / remaining term, comment, action taken by, interest
    method and rate, EMI amount and notes are empty.
  - Choosing any loan category other than Salary Advance returns no rows.
- DEWS: USD salary and previously accrued amount are empty; exit reason code is the exit
  request's reason text (HRMS has no DIFC reason codes).
- HRMS payroll does not calculate social insurance. Without payslip lines, the shares are
  computed from the contribution setting, as described above.
