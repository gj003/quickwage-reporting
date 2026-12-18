# Asset reports

All routes need a bearer token and the HRMS permission `ASSETS` → `ASSET_REPORTS`. Data is always
scoped to the token's company.

| Method | Path | Purpose |
| --- | --- | --- |
| GET | `/reports/assets` | Report catalog: title, description, filters, required filters, columns, formats, schedulable. |
| GET | `/reports/assets/filters` | Dropdown options: categories, types (with `category_id` and `custom_fields`), asset statuses, locations, employment statuses, warranty statuses, date presets. |
| GET | `/reports/assets/{type}` | Run a report: one page of rows (`page`, `limit` ≤ 500) plus filters and `columns`. |
| GET | `/reports/assets/{type}/columns` | Standard columns (key, label, kind, position) for Customise Columns. |
| POST | `/reports/assets/{type}/exports` | Download: body `{ "format", "filters": {...}, "columns": [...] }`. |
| GET | `/reports/assets/exports[/{id}[/download]]` | My downloads / status / the file. DELETE `exports/{id}` removes it. |
| GET / POST | `/reports/assets/views` | My saved views / Save As New. |
| GET / PATCH / DELETE | `/reports/assets/views/{id}` | Open / Save, Rename (`name`) or set default (`is_default`) / delete. |
| GET | `/reports/assets/schedules/options` | Create a Schedule panel: schedulable reports, frequencies, times, time zones, weekdays, First…Last, dates, formats, limits, defaults. |
| GET | `/reports/assets/schedules/recipients` | Employee picker for Recipients / CC (`search`). |
| GET / POST | `/reports/assets/schedules` | Scheduled reports / create. |
| GET / PATCH / DELETE | `/reports/assets/schedules/{id}` | Open / Edit (pause/resume via `status`) / Delete. |
| GET | `/reports/assets/schedules/{id}/logs` | View Logs. |

`{type}`: `all-assets`, `all-assets-in-each-asset-type`, `recovered-assets`.

| Report | Required | Other filters | Download | Schedule |
| --- | --- | --- | --- | --- |
| All Assets | `category_ids`, `type_ids` | `asset_status`, `location_ids`, `employment_status`, `warranty_status`, warranty expiry, `search`, `column_filters` | Excel | Yes |
| All Assets in Each Asset Type | `category_ids`, `type_ids` | as above without `employment_status` | Excel | Yes |
| Recovered Assets | recovered date | `category_ids`, `type_ids`, `location_ids`, `search`, `column_filters` | Excel, PDF | No |

A missing required filter returns 400 with Keka's prompt, e.g. *"Please select Asset Category, Asset
Type and click run to view the report."*

Filter values (multi-selects comma-separated):

- `asset_status`: `AVAILABLE`, `NOT_AVAILABLE`, `ASSIGNED` (an unavailable reason makes an asset Not Available, as in HRMS).
- `employment_status`: `WORKING`, `RELIEVED` (of the current assignee; relieved = deactivated, `INACTIVE`,
  or exited). Unassigned assets match neither.
- `warranty_status`: `NOT_APPLICABLE` (no expiry date), `ACTIVE`, `EXPIRED`, derived from Warranty Expires On.
- Warranty Expires On: `warranty_preset` `NEXT_7_DAYS` | `NEXT_30_DAYS` | `NEXT_90_DAYS` (today included), or
  `CUSTOM` / omitted with `warranty_from`, `warranty_to`.
- Asset Recovered On Date: `recovered_preset` `LAST_7_DAYS` | `LAST_14_DAYS` | `LAST_30_DAYS`, or
  `recovered_from` + `recovered_to`. As observed in Keka, presets end yesterday (on 18 Dec, Last 7 days is 11–17 Dec).
- `column_filters` (Show Column Filters): column key → text, each a case-insensitive "contains" on the column as
  displayed (dates match `2026-12-16` and `16 Dec 2026`). JSON text in query strings, an object in bodies.

Presets are resolved when the report runs, so saved views and schedules roll forward.

## Columns

**All Assets**: Asset Id, Asset Name, Asset Description, Asset Category, Asset Type, Purchased On, Warranty
expiry status, Warranty expires on, Asset Condition, Asset Status, Reason if Not Available, Acknowledgement
Status, Assigned To Employee Number, Employee Name if Assigned, Employment status, Employee Department if
Assigned, Employee Sub Department if Assigned, Date of Asset Assignment, Asset Location.

**All Assets in Each Asset Type**: the same without Employment status, with Asset Location fourth, followed
by one column per custom field of the selected types (`cf_<name>`, listed per type in `GET …/filters`).

**Recovered Assets**: Asset Id, Asset Name, Asset Description, Asset Location, Asset Category, Asset Type,
Assigned To, Assigned Employee Department, Assigned Employee Sub Department, Assigned On, Condition During
Assignment, Recovered By, Recovered On, Condition During Recovery, Asset damage recovery mode, Asset damage
charge, Asset damage comment, Damage recovery status.

JSON rows also carry the user ids behind names (`employee_user_id_if_assigned`, `assigned_to_user_id`,
`recovered_by_user_id`) to link to profiles. Dates are `YYYY-MM-DD` in JSON and `16 Dec 2026` in files.

## Downloads, views and schedules

These come from the shared reporting platform; see [expense-reports.md](expense-reports.md#download-flow).
A quick download comes back `COMPLETED`; a slow one comes back `PROCESSING` with *"Your report is being
generated. We will notify you when it is ready to download."* and the user is notified when it is ready.
Asking for a format the report does not offer returns 400.

A saved view stores filters (including `column_filters`), visible columns in order, `show_column_filters`
and `is_default`; it must include the report's required filters. Rename with `PATCH views/{id}` and a
new `name`.

Schedules (all modules) now also support:

- Weekly on several days: `days_of_week: [1, 3, 5]` (0 = Sunday). `day_of_week` alone still works.
- Monthly "Send on" First…Fourth or Last + Day: `week_of_month: 1-5` (5 = Last) with `day_of_week`;
  "Custom Date" stays `day_of_month`.

These are new nullable columns on `report_schedules` (`days_of_week`, `week_of_month`), added by
`migration:prodrun`. SFTP export is shown as an upgrade in Keka and is not implemented.

## Data gaps (HRMS schema)

- HRMS has no sub-departments, does not record the asset's condition at assignment, and does not track
  whether a damage charge was collected: those columns read "Not Available".
- `assets.location_id` is free text in HRMS; it is matched to a company `hrms_address` id for the name.

## Tests

`npm test` runs the unit specs. The SQL and file exports are verified against PostgreSQL by
`src/reports/assets/asset-reports.postgres.spec.ts`:
`REPORTING_POSTGRES_TESTS=1 REPORTING_TEST_DATABASE_URL=postgres://…/<db name containing "test"> npx vitest run src/reports/assets`.
