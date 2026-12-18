# Expense & Advance reports

All routes need a bearer token and the HRMS permission `EXPENSE` → `VIEW_EXPENSE_DASHBOARD`
(the permission HRMS uses for its own expense reports). Data is always scoped to the token's company.

| Method | Path | Purpose |
| --- | --- | --- |
| GET | `/reports/expenses` | Report catalog (title, description, accepted filters, columns). Paginated, `search`. |
| GET | `/reports/expenses/filters` | Dropdown options: business units, departments, locations, legal entities, cost centers, projects, currencies, statuses, payment modes. |
| GET | `/reports/expenses/{type}` | Run a report: one page of rows (`page`, `limit` ≤ 500) plus filters. |
| POST | `/reports/expenses/{type}/exports` | Download: body `{ "format": "xlsx" \| "pdf", ...filters }`. Returns the export job. |
| GET | `/reports/expenses/exports` | The user's downloads (paginated; `status`, `report_type`, `format`, `search`). |
| GET | `/reports/expenses/exports/{id}` | Export status. |
| GET | `/reports/expenses/exports/{id}/download` | The file (409 while generating or failed, 410 once expired). |
| DELETE | `/reports/expenses/exports/{id}` | Remove from the list (soft delete). |
| GET | `/reports/expenses/{type}/columns` | Every column of the report (key, label, kind, position) for Customise Columns. |
| GET / POST | `/reports/expenses/views` | My saved views (filter `report_type`, `search`) / Save As New. |
| GET / PATCH / DELETE | `/reports/expenses/views/{id}` | Open / Save, Rename or set default / delete (soft). |
| GET | `/reports/expenses/schedules/options` | Create a Schedule panel: reports, frequencies, times, time zones, days, formats, limits, defaults. |
| GET | `/reports/expenses/schedules/recipients` | Employee picker for Recipients / CC (`search`). |
| GET / POST | `/reports/expenses/schedules` | Scheduled reports list (filter `report_type`, `frequency`, `status`, `search`) / create. |
| GET / PATCH / DELETE | `/reports/expenses/schedules/{id}` | Open / Edit (incl. pause/resume via `status`) / Delete (soft). |
| GET | `/reports/expenses/schedules/{id}/logs` | View Logs: next trigger, last modified (by), created, delivery history. |

`{type}`: `travel-desk-booking-history`, `advance-requests`, `advance-settlements`,
`cost-center-wise-expenses`, `expense-category-summary`, `expense-claims`, `expense-claim-breakup`,
`expense-claims-paid-outside-payroll`, `expense-claims-yet-to-be-paid-outside-payroll`, `project-wise-expenses`.

Filters (query for runs, body for exports; multi-selects are comma-separated): `from_date`, `to_date`,
`status`, `payment_mode`, `currency`, `project_ids`, `cost_center_ids`, `business_unit_ids`,
`department_ids`, `location_ids`, `legal_entity_ids`, `search`. Each report accepts only the filters
listed in its catalog entry; others return 400.

## Download flow

1. `POST …/exports`. If the file is ready within `REPORT_EXPORT_SYNC_WAIT_MS` (default 5 s) the job
   comes back `COMPLETED` with `download_path`: fetch it.
2. Otherwise it comes back `QUEUED`/`PROCESSING` with the message *"Your report is being generated. We
   will notify you when it is ready to download."* Show it; generation continues in the background.
3. When done, the user gets a REPORTING inbox notification (and a push if Firebase is enabled) that
   opens `REPORT_DOWNLOADS_ACTION_LINK`. Per `push-notifications.md`, it carries no file URL or report data.
   Failures notify too. The frontend lists `GET …/exports` and downloads from `download_path`.

Files are stored in `report_export_jobs` (new table, added by `migration:prodrun`) and kept for
`REPORT_EXPORT_TTL_HOURS`. Exports run inside the API process (at most `REPORT_EXPORT_CONCURRENCY` at a
time per instance); jobs interrupted by a restart are marked FAILED on the next start.

## Columns and saved views

Runs accept `columns=key1,key2` (query) and exports `"columns": [...]` (body) to choose and order
columns; keys come from `GET …/{type}/columns`. A saved view stores filters, columns,
`show_column_filters` and `is_default` per user and report. Names are unique per user and report
(case-insensitive); setting a view as default clears the previous default.

## Schedules

A schedule emails the report (xlsx or pdf) to recipients and CC on a daily, weekly (`days_of_week`
such as `[1, 3, 5]`, or a single `day_of_week`; 0 = Sunday) or monthly basis at `run_time` in
`time_zone`. Monthly is either a date (`day_of_month` 1-31; short months use their last day) or
the First…Fourth/Last weekday (`week_of_month` 1-5, 5 = Last, with `day_of_week`). It can be created from a saved view (`report_saved_view_id`), whose filters and columns
are copied. Recipients must be active employees of the company. As in Keka, the data goes to every
recipient regardless of their own access, so the UI should confirm before saving. Schedules are
listed and edited by their creator.

Every API instance polls every `REPORT_SCHEDULER_INTERVAL_MS`; due schedules are claimed with
`FOR UPDATE SKIP LOCKED`, so each slot is sent once even with several instances. A slot missed while
the API was down is sent once on the next poll. Before each run the owner's access is re-checked: a
schedule whose owner left or lost `VIEW_EXPENSE_DASHBOARD` records a FAILED run and sends nothing.
Delivery needs the AWS SES settings; each attempt is listed under View Logs.

## Data gaps (HRMS schema)

- Advance requests have no title, category, project, cost center or travel fields, so those columns read
  "Not Available". Sub department is not modelled either.
- There is no projects table: the project column uses an item custom field named "Project"/"Project Name",
  else the project id.
- Travel desk "Booking Amount" is the request's estimated budget; "Confirmed Bookings" counts destinations.
- Item details (billing number, merchant, distance, travel from/to, ...) come from expense category custom
  fields, matched by field name.

## Tests

`npm test` runs the unit specs. The SQL is verified against PostgreSQL by
`src/reports/expense/expense-reports.postgres.spec.ts`:
`REPORTING_POSTGRES_TESTS=1 REPORTING_TEST_DATABASE_URL=postgres://…/<db name containing "test"> npx vitest run src/reports/expense`.
