import type { EmployeeReportScope } from './employee-report-scope.js';

export interface EmployeeMasterFilters {
  /** Employee statuses to include; empty or undefined means all. */
  statuses?: string[];
  departmentId?: number;
  businessUnitId?: number;
  legalEntityId?: string;
  locationId?: number;
}

export interface EmployeeMasterQueryInput {
  companyId: string;
  viewerUserId: string;
  scope: EmployeeReportScope;
  filters: EmployeeMasterFilters;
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
  const params: unknown[] = [];
  const bind = (value: unknown): string => {
    params.push(value);
    return `$${params.length}`;
  };

  const columns = EMPLOYEE_MASTER_COLUMNS.filter((c) => input.includeSensitive || !c.sensitive);
  const select = columns.map((c, i) => `${c.sql} AS c${i}`).join(',\n    ');

  // $1 is always the company; scope subqueries reuse it.
  const company = bind(input.companyId);
  const where = [`u.company_id = ${company}`, 'u.deleted_at IS NULL'];

  const { filters } = input;
  if (filters.statuses?.length) where.push(`u.active_status = ANY(${bind(filters.statuses)})`);
  if (filters.departmentId !== undefined)
    where.push(`j.department_id = ${bind(filters.departmentId)}`);
  if (filters.businessUnitId !== undefined)
    where.push(`j.business_unit_id = ${bind(filters.businessUnitId)}`);
  if (filters.legalEntityId) where.push(`j.legal_entity_id = ${bind(filters.legalEntityId)}`);
  if (filters.locationId !== undefined)
    where.push(`j.work_location_id = ${bind(filters.locationId)}`);

  let cte = '';
  if (!input.scope.companyWide) {
    // Bound only when a scope uses it: Postgres rejects parameters it can't type.
    let viewer: string | undefined;
    const me = () => (viewer ??= bind(input.viewerUserId));
    const allowed: string[] = [];
    if (input.scope.reportingTree) {
      cte = `WITH RECURSIVE reporting_tree AS (
    SELECT jd.user_id FROM job_details jd
    WHERE jd.reporting_manager_user_id = ${me()} AND jd.deleted_at IS NULL
  UNION
    SELECT jd.user_id FROM job_details jd
    JOIN reporting_tree rt ON jd.reporting_manager_user_id = rt.user_id
    WHERE jd.deleted_at IS NULL
)
`;
      allowed.push('u.user_id IN (SELECT user_id FROM reporting_tree)');
    }
    if (input.scope.headedDepartments) {
      allowed.push(
        `j.department_id IN (SELECT id FROM departments WHERE department_head_id = ${me()} AND company_id = ${company} AND deleted_at IS NULL)`,
      );
    }
    if (input.scope.headedBusinessUnits) {
      allowed.push(
        `j.business_unit_id IN (SELECT id FROM business_units WHERE user_head_id = ${me()} AND company_id = ${company} AND deleted_at IS NULL)`,
      );
    }
    // No scope at all must return nothing, never everything.
    where.push(allowed.length ? `(${allowed.join(' OR ')})` : 'FALSE');
  }

  const limit = input.limit !== undefined ? `\nLIMIT ${bind(input.limit)}` : '';

  const sql = `${cte}SELECT
    ${select}
FROM "user" u
JOIN job_details j ON j.user_id = u.user_id AND j.deleted_at IS NULL
LEFT JOIN user_info ui ON ui.user_id = u.user_id AND ui.deleted_at IS NULL
LEFT JOIN departments d ON d.id = j.department_id
LEFT JOIN designations des ON des.id = j.designation_id
LEFT JOIN business_units bu ON bu.id = j.business_unit_id
LEFT JOIN legal_entity le ON le.legal_entity_id = j.legal_entity_id
LEFT JOIN hrms_address loc ON loc.id = j.work_location_id
LEFT JOIN "user" m ON m.user_id = j.reporting_manager_user_id
LEFT JOIN user_info mi ON mi.user_id = m.user_id AND mi.deleted_at IS NULL
WHERE ${where.join('\n  AND ')}
ORDER BY u.emp_id NULLS LAST, u.user_id${limit}`;

  return { sql, params };
}

/** Maps a raw `c0..cN` row to labelled columns. */
export function toLabelledRow(includeSensitive: boolean) {
  const labels = EMPLOYEE_MASTER_COLUMNS.filter((c) => includeSensitive || !c.sensitive).map(
    (c) => c.label,
  );
  return (raw: Record<string, unknown>): Record<string, unknown> =>
    Object.fromEntries(labels.map((label, i) => [label, raw[`c${i}`] ?? '']));
}
