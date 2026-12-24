# Payroll reports

All routes need a bearer token and the HRMS permission `PAYROLL` → `PAYROLL_REPORTS`. Data is always
scoped to the token's company.

| Method | Path | Purpose |
| --- | --- | --- |
| GET | `/reports/payroll` | Report catalog: title, description, `available`, filters, required filters, columns, formats, schedulable. |
| GET | `/reports/payroll/filters` | Dropdown options: countries, currencies, pay groups, date presets, financial years, remuneration types, frequencies, employment statuses, job titles, cost centers, business units, departments, locations. |
| GET | `/reports/payroll/{type}` | Run a report: one page of rows (`page`, `limit` ≤ 500) plus filters and `columns`. |
| GET | `/reports/payroll/{type}/columns` | **Every** column for Customise Columns: key, label, kind, position, `default_visible` — including the company's salary components (`comp_*`) and bonus types (`bonus_*`). |
| POST | `/reports/payroll/{type}/exports` | Download: body `{ "format": "xlsx", "filters": {...}, "columns": [...] }`. |
| GET | `/reports/payroll/exports[/{id}[/download]]` | My downloads / status / the file. DELETE `exports/{id}` removes it. |
| GET / POST | `/reports/payroll/views` | My saved views / Save As New. |
| GET / PATCH / DELETE | `/reports/payroll/views/{id}` | Open / Save, **Rename** (`name`) or set default (`is_default`) / delete. |
| GET | `/reports/payroll/schedules/options` | Create a Schedule panel (see below). |
| GET | `/reports/payroll/schedules/recipients` | Employee picker for Recipients / CC (`search`). |
| GET / POST | `/reports/payroll/schedules` | Scheduled reports / create. |
| GET / PATCH / DELETE | `/reports/payroll/schedules/{id}` | Open / Edit (pause/resume via `status`) / Delete. |
| GET | `/reports/payroll/schedules/{id}/logs` | View Logs. |

## Reports

| `{type}` | Required | Other filters | Schedule |
| --- | --- | --- | --- |
| `bonus-status-report` | `pay_group_ids`, date range | `country`, org filters | Yes |
| `current-ctc` | – | `currency`, `pay_group_ids`, `remuneration_type`, org filters | Yes |
| `current-regular-salary` | – | as Current CTC | Yes |
| `current-salary-structure` | `pay_group_ids`, `remuneration_type`, `frequency` | `country`, org filters | Yes |
| `current-salary-structure-with-bonus` | – | as Current CTC | Yes |
| `employee-ctc-report` | `pay_group_ids`, date range, `remuneration_type` | org filters | No (as in Keka) |
| `financial-information` | – | `currency`, `pay_group_ids`, org filters | Yes |
| `paygroup-configuration-based-ctc` | – | as Current CTC | No (as in Keka) |
| `perks-information` | `pay_group_ids`, `financial_year` | org filters | Yes |
| `salary-revision-report` | `pay_group_ids`, date range | org filters | Yes |
| `employee-bank-details-report` | – | `search`, `column_filters` | No (download only) |

Org filters: `employment_status` (`WORKING`, `RELIEVED`), `job_title_ids`, `cost_center_ids`,
`business_unit_ids`, `department_ids`, `location_ids`, `search` (employee number / name),
`column_filters`. Every report downloads as Excel.

A missing required filter returns 400 with Keka's prompt, e.g. *"Please select Pay Group, Date Range and
click run to view the report."* A filter the report does not take returns 400.

Filter values (multi-selects comma-separated):

- Date range: `date_preset` `LAST_7_DAYS` | `LAST_14_DAYS` | `LAST_30_DAYS` (the days before today, as in
  Keka: on 21 Dec, Last 30 days is 21 Nov–20 Dec), or `CUSTOM` / omitted with `from_date` + `to_date`.
  It applies to the payout date (Bonus Status) or the revision's effective date (Employee CTC, Salary
  Revision). Presets resolve when the report runs, so views and schedules roll forward.
- `financial_year`: `2027-2028` = APR 2027 – MAR 2028 (effective date of the perk).
- `remuneration_type`: `ANNUAL`, `MONTHLY`, `DAILY`, `HOURLY`, `PIECE_UNITS`. `frequency`: `ANNUALLY` |
  `MONTHLY` (Current Salary Structure shows amounts per month).
- `country` (`IN`) and `currency` (`INR`) select pay groups by their country / currency.
- `column_filters`: column key → text, case-insensitive "contains" on the column as displayed. Standard
  columns only (not components, bonus types or computed totals).

## Columns

Each report starts with Employee Number, Employee Name (JSON rows also carry `employee_user_id` for the
profile link), then, unless noted, Pay Group, Employment Status, Worker Type, Job Title, Department, Sub
Department, Location, Business Unit, Cost Center.

- **Bonus Status**: … Payroll Type, Bonus Type, Payable Amount, Payout Date, Note, Paid Amount, Paid Date,
  Status, Remarks.
- **Current CTC**: Date of Joining, Pay Group, Remuneration Type, …, Revision Effective From, Last Updated
  on, Total CTC, Total Bonus, *one column per bonus type*, Total Perk, Regular Salary, *earning
  components*, Total, *other components (contributions, deductions)*.
- **Current Regular Salary**: Date of Joining, …, Structure Name, Salary, Revision Effective From, Last
  Updated on.
- **Current Salary Structure**: Date of Joining, …, Frequency (hidden by default), Revision Effective From,
  Last Updated on, Annual, *earning components*, Total, *other components*, Net Pay.
- **Current Salary Structure with Bonus**: Date of Joining, …, Current Salary + Bonus, Total Bonus, *bonus
  types*, Current Salary, *earning components*, Total, *other components*.
- **Employee CTC Report**: Date of Joining, …, CTC Effective From Date, Version, CTC, Total Bonus, Total
  Outside Components, *components*.
- **Financial Information**: … Payment Mode, Bank Name, Account Number, Name on the account, IFSC Code,
  PAN Number, Date Of Birth on PAN, Name on PAN Card, Parent's/Spouse's Name, Aadhaar Card Number,
  Aadhaar Enrolment No, Name (As on Aadhaar Card), Date Of Birth on Aadhaar, Address on Aadhaar, Gender on
  Aadhaar, ABRY Eligibility, PF Details Available, PF Number, PF Date Joined, PF Account Name, UAN, ESI
  Eligible, ESI Number, PT State, PT Registered Location.
- **Paygroup Configuration Based CTC**: Date of Joining, Pay Group (hidden by default), Remuneration Type,
  Employment Status, Job Title, Department, Location, Business Unit, Cost Center, *Part of CTC
  components*, Inside total(A), *Outside CTC components*, Outside total(B), Total(A+B).
- **Perks Information**: … Perquisite, Perquisite Type, Amount, Taxable Amount.
- **Salary Revision Report**: … Previous CTC, Revised CTC, Percentage Change in CTC, Amount Change in CTC,
  Previous Regular Salary, Revised Regular Salary, Percentage Change in Regular Salary, Amount Change in
  Regular Salary, Revised On (UTC), Effective From, Revised By.
- **Employee Bank Details Report**: Employee Number, Full Name, Salary Payment Mode, Bank Name, Account
  Number, Name on the Account, IFSC Code.

*Italic* groups are the company's own: salary components it owns or enables on a pay group (in pay group
display order, key `comp_<code>`, e.g. `comp_basic`) and its bonus types (`bonus_<type>`). `GET
…/{type}/columns` lists them with everything else. A view or schedule that names a component the company
later removes simply drops that column.

Dates are `YYYY-MM-DD` in JSON and `16 Dec 2026` in files; Revised On is an ISO timestamp (UTC).

### How values are worked out

- **Current salary** is the employee's latest active revision effective on or before today, as HRMS reads
  it (rejected revisions skipped); without one, `user_payroll.annual_salary`. Reports list employees with
  a pay group or a revision.
- **Components** come from the revision's `salary_breakup` items, matched to components by code or name;
  `amount` / `monthlyAmount` are monthly, `annualAmount` yearly. *Total* = earnings (items no component
  matches count as earnings); *Net Pay* = earnings − deductions.
- **Bonuses** in Current CTC / with Bonus: active, not cancelled `employee_bonus` rows due in the current
  financial year (April–March). **Total CTC** = regular salary + those bonuses + active perks.
- **CTC** (Employee CTC, Salary Revision) = regular salary + the revision's bonus amount; Version numbers
  an employee's revisions from 1.
- **Outside CTC**: components a pay group marks *outside the salary structure* or *pay outside regular
  salary*. Deductions are not added to either total.
- **Aadhaar** is shown masked (`XXXX XXXX 9012`), as the Aadhaar regulations require.

## Downloads, views and schedules

These come from the shared reporting platform; see [expense-reports.md](expense-reports.md#download-flow).
A quick download comes back `COMPLETED`; a slow one comes back `PROCESSING` with *"Your report is being
generated. We will notify you when it is ready to download."* and the user is notified (inbox + push)
when it is ready or failed.

A saved view stores filters (including `column_filters`), visible columns in order (component and bonus
columns included), `show_column_filters` and `is_default`, and must include the report's required
filters. Rename with `PATCH views/{id}` and a new `name`; names are unique per user and report.

`GET schedules/options` returns what the Create a Schedule panel shows: the schedulable reports above
(with default schedule name and formats), frequencies (Daily / Weekly / Monthly), times, time zones,
weekdays, First…Last for monthly "Send on", dates 1–31, formats, the subject (50) and note (250) limits
and defaults. Recipients and CC are active employees of the company. SFTP export is shown as an upgrade
in Keka and is not implemented.

## Reports without HRMS data

These are listed in the catalog with `available: false` and the reason; running them returns **501**, and
they cannot be downloaded, saved or scheduled until HRMS records the data:

| Report | Why |
| --- | --- |
| Air Ticket Booking History, Air Ticket Request Report | HRMS has no air ticket requests or bookings (`air_ticket_policy` is a stub). |
| Bonus Revision Report | HRMS keeps only a bonus's current amount, not its revisions (promised amount, revised by / on). |
| Leave Advance Liability Report | HRMS has no leave advance domain (`LEAVE_ADVANCE_DOMAIN_NOT_AVAILABLE`); GCC only, and Keka could not run it either. |

## Data gaps (HRMS schema)

- No sub-departments: Sub Department reads "Not Available".
- No bonus remarks, perquisite type or perquisite taxable value: those read "Not Available".
- PAN / Aadhaar details come from `user_verified_data` (the id and the verification provider's payload);
  Parent's/Spouse's Name and Aadhaar Enrolment No are filled only when the payload has them.

## Tests

`npm test` runs the unit specs. The SQL and the Excel export are verified against PostgreSQL by
`src/reports/payroll/payroll-reports.postgres.spec.ts`:
`REPORTING_POSTGRES_TESTS=1 REPORTING_TEST_DATABASE_URL=postgres://…/<db name containing "test"> npx vitest run src/reports/payroll`.
