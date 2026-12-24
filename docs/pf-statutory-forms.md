# PF Statutory Forms

Payroll > Reports > PF Statutory Forms (Keka ids 91–103), under `/reports/pf-statutory`, on the
payroll run report engine. Same platform features as the other payroll reports: columns
(`{type}/columns`), downloads with in-progress status and a push notification
(`{type}/exports`), saved views (save, rename, default), schedules and `schedules/options`.

Permission: PAYROLL / PAYROLL_REPORTS. Filter dropdowns: `GET /reports/pf-statutory/filters`
(pay groups, payroll months, financial years, `pfEstablishments`, `ecrFileTypes`,
`payrollTabs`, date presets 7 / 14 / 30 days / custom, org dimensions).

## Reports

| Report | Route | Keka screen | Formats | Schedule |
|---|---|---|---|---|
| Aadhar (UIDAI) Submission Form | `aadhaar-submission-form` | file | pdf, xlsx | no |
| PF Admin Charges Report | `pf-admin-charges-report` | grid | xlsx, pdf | yes |
| PF Arrear Report | `pf-arrear-report` | grid | xlsx, pdf | yes |
| PF Contribution card - Form 6A | `pf-contribution-card-form-6a` | file | pdf, xlsx | no |
| PF Employee wise contribution - Form 3A | `pf-employee-wise-contribution-form-3a` | file | pdf, xlsx | no |
| PF Exit Employees bulk upload form | `pf-exit-employees-bulk-upload-form` | grid | xlsx, txt | no |
| PF Exits Statement - Form 10 | `pf-exits-statement-form-10` | file | pdf, xlsx | no |
| PF Joinee Statement - Form 5 | `pf-joinee-statement-form-5` | file | pdf, xlsx | no |
| PF Monthly Electronic Return (ECR) | `pf-monthly-electronic-return` | grid | xlsx, pdf, txt | yes |
| PF Monthly Statement - Form 12A (Revised) | `pf-monthly-statement-form-12a` | file | pdf, xlsx | no |
| PF new joinees bulk upload form | `pf-new-joinees-bulk-upload-form` | grid | xlsx, txt | no |
| PF Remittance Report | `pf-remittance-report` | grid | xlsx, pdf | yes |
| PF Summary Report | `pf-summary-report` | grid | xlsx, pdf | yes |

Required filters follow Keka: Pay Group, Year, Month and PF Establishment ID (Form 3A:
Financial Year instead of Year / Month; ECR also ECR File Type; bulk upload forms: Exit Date
or Date Of Joining and Pay Group). New request filters: `pf_establishment_id`,
`ecr_file_type` (`ECR_V2`, `ARREAR_ECR`), `payroll_tab` (`CONSOLIDATED`, `REGULAR`,
`OFF_CYCLE`).

`txt` is the EPFO upload format: one line per row, values joined by `#~#`, no header.

## Where the figures come from

HRMS stores per payslip only the employee and employer PF shares
(`calculation_json.taxAndStat.effective.pf` / `pfEmployer`). The rest is derived:

- EPF wages = employee share ÷ the pay group's PF rate (`payroll_contribution_setting`, 12% default).
- EPS / EDLI wages = EPF wages capped at ₹15,000; EPS only when `user_payroll.eps_member`.
- EPS (A/C 10) = 8.33% of EPS wages, taken from the employer share; the rest is EPF (A/C 1).
- EDLI (A/C 21) = 0.5% of EDLI wages (0 when the PF setting's `type_settings.edli_exempted`).
- EPF admin (A/C 2) = 0.5% of EPF wages; ₹500 minimum per establishment and month in the
  Remittance tile and Form 12A. EDLI admin (A/C 22) is 0 (abolished in 2017).
- NCP days = LOP days. Amounts are whole rupees.
- Arrears (PF Arrear Report, Arrear ECR, arrear admin charges): HRMS computes PF on the whole
  month, so the arrear part is the LOP reversal arrears' share of the month's gross.

Establishment of an employee: `user_payroll.pf_establishment_id`, else the PF setting's
`type_settings.establishment_id`, else the pay group's PF `payroll_statutory_filing_detail`,
else the legal entity's `epfo_establishment_number`.

Other sources: UAN, PF number, PF joining date, ABRY from `user_payroll`; Aadhaar, passport and
PAN names from `employee_identity_document` (Aadhaar falls back to `user_verified_data`);
father's / husband's name from `user_family` (FATHER, else SPOUSE), else the Aadhaar
document's parent/spouse name; exits from approved / exited `employee_exit_request`;
joinees by date of joining (Form 5: date of joining the fund when set).

## Gaps (shown empty)

- Previous member id, previous service period, disability (handicapped, locomotive, hearing,
  visual), higher voluntary contribution rate: HRMS does not record them.
- Exit reason code is always `C` (cessation): HRMS records only resignation / termination.
- Refunds and "Ref. of advance" are 0: HRMS has no PF refunds or advances.
- Forms are tables in the PDF, not the printed EPFO layout.
- Form 6A covers April of the financial year to the selected month.
