import {
  EMPLOYEE_JOINS,
  ParamBinder,
  buildEmployeeWhere,
  type EmployeeFilters,
  type EmployeeQueryContext,
} from './employee-query-base.js';

export type EmployeeMasterFilters = EmployeeFilters;

export interface EmployeeMasterQueryInput extends EmployeeQueryContext {
  includeSensitive: boolean;
  limit?: number;
}

interface ColumnDef {
  label: string;
  sql: string;
  sensitive?: boolean;
}

/**
 * Report columns, in output order. `label` is the header in PDF/XLSX/JSON.
 * Sensitive columns (personal contact and demographic data) are only
 * selected for users with VIEW_SENSITIVE_EMPLOYEE_REPORTS.
 */
export const EMPLOYEE_MASTER_COLUMNS: readonly ColumnDef[] = [
  { label: 'Employee ID', sql: 'u.emp_id' },
  {
    label: 'Employee Name',
    sql: `NULLIF(TRIM(CONCAT_WS(' ', ui.first_name, ui.middle_name, ui.last_name)), '')`,
  },
  { label: 'Display Name', sql: 'ui.display_name' },
  { label: 'Work Email', sql: 'u.email' },
  { label: 'Status', sql: 'u.active_status' },
  { label: 'Department', sql: 'd.name' },
  { label: 'Designation', sql: 'des.name' },
  { label: 'Business Unit', sql: 'bu.name' },
  { label: 'Legal Entity', sql: 'le.registered_company_name' },
  { label: 'Location', sql: `NULLIF(CONCAT_WS(', ', loc.title, loc.city), '')` },
  { label: 'Employment Type', sql: 'j.employment_type' },
  { label: 'Time Type', sql: 'j.employment_time_type' },
  { label: 'Date of Joining', sql: `TO_CHAR(j.date_of_joining, 'YYYY-MM-DD')` },
  { label: 'Reporting Manager ID', sql: 'm.emp_id' },
  {
    label: 'Reporting Manager',
    sql: `NULLIF(TRIM(CONCAT_WS(' ', mi.first_name, mi.last_name)), '')`,
  },
  { label: 'Mobile', sql: 'u.phone', sensitive: true },
  { label: 'Personal Email', sql: 'ui.personal_email', sensitive: true },
  { label: 'Gender', sql: 'ui.gender', sensitive: true },
  { label: 'Date of Birth', sql: 'ui.dob', sensitive: true },
];

export const EMPLOYEE_MASTER_MAX_PREVIEW_ROWS = 500;

/**
 * Builds the parameterised SQL for the Employee Master report. Every value
 * comes in as a bind parameter; only fixed column/condition text is inlined.
 */
export function buildEmployeeMasterQuery(input: EmployeeMasterQueryInput): {
  sql: string;
  params: unknown[];
} {
  const binder = new ParamBinder();
  const columns = EMPLOYEE_MASTER_COLUMNS.filter((c) => input.includeSensitive || !c.sensitive);
  const select = columns.map((c, i) => `${c.sql} AS c${i}`).join(',\n    ');
  const { cte, where } = buildEmployeeWhere(input, binder);

  const limit = input.limit !== undefined ? `\nLIMIT ${binder.bind(input.limit)}` : '';

  const sql = `${cte}SELECT
    ${select}
${EMPLOYEE_JOINS}
LEFT JOIN "user" m ON m.user_id = j.reporting_manager_user_id
LEFT JOIN user_info mi ON mi.user_id = m.user_id AND mi.deleted_at IS NULL
WHERE ${where.join('\n  AND ')}
ORDER BY u.emp_id NULLS LAST, u.user_id${limit}`;

  return { sql, params: binder.params };
}

/** Maps a raw `c0..cN` row to labelled columns. */
export function toLabelledRow(includeSensitive: boolean) {
  const labels = EMPLOYEE_MASTER_COLUMNS.filter((c) => includeSensitive || !c.sensitive).map(
    (c) => c.label,
  );
  return (raw: Record<string, unknown>): Record<string, unknown> =>
    Object.fromEntries(labels.map((label, i) => [label, raw[`c${i}`] ?? '']));
}
