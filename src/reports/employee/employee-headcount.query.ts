import { BadRequestException } from '@nestjs/common';
import {
  EMPLOYEE_JOINS,
  ParamBinder,
  buildEmployeeWhere,
  type EmployeeQueryContext,
} from './employee-query-base.js';

/** Dimensions the headcount can be grouped by: header label and the SQL of its value. */
export const HEADCOUNT_GROUPS = {
  department: { label: 'Department', sql: 'd.name' },
  business_unit: { label: 'Business Unit', sql: 'bu.name' },
  legal_entity: { label: 'Legal Entity', sql: 'le.registered_company_name' },
  location: { label: 'Location', sql: `NULLIF(CONCAT_WS(', ', loc.title, loc.city), '')` },
  designation: { label: 'Designation', sql: 'des.name' },
  employment_type: { label: 'Employment Type', sql: 'j.employment_type' },
} as const;

export type HeadcountGroup = keyof typeof HEADCOUNT_GROUPS;

/** Count columns: output label, raw alias and the (constant) condition counted. */
const COUNTS = [
  { label: 'Headcount', alias: 'total', when: 'TRUE' },
  { label: 'Active', alias: 'active', when: `u.active_status = 'ACTIVE'` },
  { label: 'Probation', alias: 'probation', when: `u.active_status = 'PROBATION'` },
  { label: 'Male', alias: 'male', when: `ui.gender = 'M'` },
  { label: 'Female', alias: 'female', when: `ui.gender = 'F'` },
  { label: 'Other', alias: 'other', when: `ui.gender = 'O'` },
  {
    label: 'Gender Not Set',
    alias: 'unspecified',
    when: `ui.gender IS NULL OR ui.gender NOT IN ('M', 'F', 'O')`,
  },
] as const;

const NOT_ASSIGNED = 'Not Assigned';
const TOTAL = 'Total';

/** Count column headers, in output order. */
export const HEADCOUNT_COUNT_LABELS = COUNTS.map((c) => c.label);

export function parseGroupBy(value: string | undefined): HeadcountGroup {
  const key = (value || 'department').toLowerCase();
  if (!(key in HEADCOUNT_GROUPS)) {
    throw new BadRequestException(
      `group_by must be one of: ${Object.keys(HEADCOUNT_GROUPS).join(', ')}`,
    );
  }
  return key as HeadcountGroup;
}

export interface HeadcountQueryInput extends EmployeeQueryContext {
  groupBy: HeadcountGroup;
}

/** One row per group value; all values are bound, only fixed SQL is inlined. */
export function buildHeadcountQuery(input: HeadcountQueryInput): {
  sql: string;
  params: unknown[];
} {
  const binder = new ParamBinder();
  const { cte, where } = buildEmployeeWhere(input, binder);
  const group = HEADCOUNT_GROUPS[input.groupBy].sql;
  const counts = COUNTS.map((c) => `COUNT(*) FILTER (WHERE ${c.when}) AS ${c.alias}`).join(
    ',\n    ',
  );

  const sql = `${cte}SELECT
    ${group} AS grp,
    ${counts}
${EMPLOYEE_JOINS}
WHERE ${where.join('\n  AND ')}
GROUP BY grp
ORDER BY grp NULLS LAST`;

  return { sql, params: binder.params };
}

/** Labels raw rows (counts come back from pg as strings) and appends a total row. */
export function toHeadcountRows(
  groupBy: HeadcountGroup,
  raw: Record<string, unknown>[],
): Record<string, string | number>[] {
  if (!raw.length) return [];
  const groupLabel = HEADCOUNT_GROUPS[groupBy].label;
  const totals = Object.fromEntries(COUNTS.map((c) => [c.label, 0])) as Record<string, number>;

  const rows = raw.map((r) => {
    const counts = Object.fromEntries(COUNTS.map((c) => [c.label, Number(r[c.alias] ?? 0)]));
    for (const c of COUNTS) totals[c.label] += counts[c.label];
    const name = typeof r.grp === 'string' && r.grp !== '' ? r.grp : NOT_ASSIGNED;
    return { [groupLabel]: name, ...counts };
  });
  return [...rows, { [groupLabel]: TOTAL, ...totals }];
}
