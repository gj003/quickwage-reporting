import {
  EMPLOYEE_JOINS,
  ParamBinder,
  buildEmployeeWhere,
  withClause,
  type EmployeeQueryContext,
} from './employee-query-base.js';

/** Output columns in order: header label, raw alias, and whether it is a count. */
export const REPORTING_MANAGER_COLUMNS = [
  { label: 'Manager ID', alias: 'emp_id' },
  { label: 'Manager Name', alias: 'name' },
  { label: 'Designation', alias: 'designation' },
  { label: 'Department', alias: 'department' },
  { label: 'Work Email', alias: 'email' },
  { label: 'Manager Status', alias: 'status' },
  { label: 'Direct Reports', alias: 'direct_reports', count: true },
  { label: 'Total Team', alias: 'total_team', count: true },
] as const;

/**
 * One row per reporting manager of the employees in scope.
 * - Direct Reports: in-scope employees whose reporting manager is this person.
 * - Total Team: in-scope employees anywhere below them in the reporting chain.
 * Filters (status, department, ...) apply to the employees counted, not to the
 * manager, so a manager outside a department still shows their team in it.
 */
export function buildReportingManagersQuery(input: EmployeeQueryContext): {
  sql: string;
  params: unknown[];
} {
  const binder = new ParamBinder();
  const { ctes, where } = buildEmployeeWhere(input, binder);

  const own = [
    `in_scope AS (
    SELECT u.user_id, j.reporting_manager_user_id AS manager_id
    ${EMPLOYEE_JOINS.replace(/\n/g, '\n    ')}
    WHERE ${where.join('\n      AND ')}
)`,
    // UNION (not UNION ALL) stops on cycles in bad reporting data.
    `chain AS (
    SELECT s.manager_id AS top_id, s.user_id FROM in_scope s WHERE s.manager_id IS NOT NULL
  UNION
    SELECT c.top_id, s.user_id FROM chain c JOIN in_scope s ON s.manager_id = c.user_id
)`,
    `counts AS (
    SELECT c.top_id,
      COUNT(DISTINCT c.user_id) AS total_team,
      (SELECT COUNT(*) FROM in_scope s WHERE s.manager_id = c.top_id) AS direct_reports
    FROM chain c
    GROUP BY c.top_id
)`,
  ];

  const sql = `${withClause([...ctes, ...own])}SELECT
    m.emp_id AS emp_id,
    NULLIF(TRIM(CONCAT_WS(' ', mi.first_name, mi.last_name)), '') AS name,
    des.name AS designation,
    d.name AS department,
    m.email AS email,
    m.active_status AS status,
    cnt.direct_reports,
    cnt.total_team
FROM counts cnt
JOIN "user" m ON m.user_id = cnt.top_id
LEFT JOIN user_info mi ON mi.user_id = m.user_id AND mi.deleted_at IS NULL
LEFT JOIN job_details mj ON mj.user_id = m.user_id AND mj.deleted_at IS NULL
LEFT JOIN designations des ON des.id = mj.designation_id
LEFT JOIN departments d ON d.id = mj.department_id
ORDER BY cnt.total_team DESC, cnt.direct_reports DESC, m.emp_id NULLS LAST`;

  return { sql, params: binder.params };
}

/** Labels a raw row; counts come back from pg as strings. */
export function toManagerRow(raw: Record<string, unknown>): Record<string, string | number> {
  return Object.fromEntries(
    REPORTING_MANAGER_COLUMNS.map((c) => {
      const value = raw[c.alias];
      if ('count' in c) return [c.label, Number(value ?? 0)];
      return [c.label, typeof value === 'string' ? value : ''];
    }),
  );
}
