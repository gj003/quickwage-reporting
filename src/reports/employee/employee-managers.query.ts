import {
  EMPLOYEE_JOINS,
  ParamBinder,
  buildEmployeeWhere,
  type EmployeeQueryContext,
} from './employee-query-base.js';

const fullName = (alias: string) =>
  `NULLIF(TRIM(CONCAT_WS(' ', ${alias}.first_name, ${alias}.last_name)), '')`;

/**
 * Reporting Managers report, one row per employee (as in Keka): the employee,
 * their reporting manager, and their L2 manager (the reporting manager's own
 * reporting manager). HRMS has no dotted-line manager, so there is no column for it.
 */
export const REPORTING_MANAGER_COLUMNS = [
  { label: 'Employee ID', sql: 'u.emp_id' },
  {
    label: 'Employee Name',
    sql: `NULLIF(TRIM(CONCAT_WS(' ', ui.first_name, ui.middle_name, ui.last_name)), '')`,
  },
  { label: 'Work Email', sql: 'u.email' },
  { label: 'Status', sql: 'u.active_status' },
  { label: 'Designation', sql: 'des.name' },
  { label: 'Department', sql: 'd.name' },
  { label: 'Business Unit', sql: 'bu.name' },
  { label: 'Location', sql: `NULLIF(CONCAT_WS(', ', loc.title, loc.city), '')` },
  { label: 'Reporting Manager ID', sql: 'm.emp_id' },
  { label: 'Reporting Manager', sql: fullName('mi') },
  { label: 'Reporting Manager Email', sql: 'm.email' },
  { label: 'L2 Manager ID', sql: 'm2.emp_id' },
  { label: 'L2 Manager', sql: fullName('m2i') },
  { label: 'L2 Manager Email', sql: 'm2.email' },
] as const;

export const REPORTING_MANAGERS_MAX_PREVIEW_ROWS = 500;

export interface ReportingManagersQueryInput extends EmployeeQueryContext {
  limit?: number;
}

/** Every value is bound; only fixed column and condition text is inlined. */
export function buildReportingManagersQuery(input: ReportingManagersQueryInput): {
  sql: string;
  params: unknown[];
} {
  const binder = new ParamBinder();
  const { cte, where } = buildEmployeeWhere(input, binder);
  const select = REPORTING_MANAGER_COLUMNS.map((c, i) => `${c.sql} AS c${i}`).join(',\n    ');
  const limit = input.limit !== undefined ? `\nLIMIT ${binder.bind(input.limit)}` : '';

  const sql = `${cte}SELECT
    ${select}
${EMPLOYEE_JOINS}
LEFT JOIN "user" m ON m.user_id = j.reporting_manager_user_id
LEFT JOIN user_info mi ON mi.user_id = m.user_id AND mi.deleted_at IS NULL
LEFT JOIN job_details mj ON mj.user_id = m.user_id AND mj.deleted_at IS NULL
LEFT JOIN "user" m2 ON m2.user_id = mj.reporting_manager_user_id
LEFT JOIN user_info m2i ON m2i.user_id = m2.user_id AND m2i.deleted_at IS NULL
WHERE ${where.join('\n  AND ')}
ORDER BY u.emp_id NULLS LAST, u.user_id${limit}`;

  return { sql, params: binder.params };
}

/** Maps a raw `c0..cN` row to labelled columns. */
export function toManagerRow(raw: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(REPORTING_MANAGER_COLUMNS.map((c, i) => [c.label, raw[`c${i}`] ?? '']));
}
