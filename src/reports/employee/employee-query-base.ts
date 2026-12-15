import type { EmployeeReportScope } from './employee-report-scope.js';

export interface EmployeeFilters {
  /** Employee statuses to include; empty or undefined means all. */
  statuses?: string[];
  departments?: IdFilter<number>;
  businessUnits?: IdFilter<number>;
  legalEntities?: IdFilter<string>;
  locations?: IdFilter<number>;
}

/** A multi-select filter (as in Keka): chosen ids, plus employees with none set. */
export interface IdFilter<T extends number | string> {
  ids: T[];
  unassigned: boolean;
}

export interface EmployeeQueryContext {
  companyId: string;
  viewerUserId: string;
  scope: EmployeeReportScope;
  filters: EmployeeFilters;
}

/** Joins every employee report can use; aliases are shared with the column SQL. */
export const EMPLOYEE_JOINS = `FROM "user" u
JOIN job_details j ON j.user_id = u.user_id AND j.deleted_at IS NULL
LEFT JOIN user_info ui ON ui.user_id = u.user_id AND ui.deleted_at IS NULL
LEFT JOIN departments d ON d.id = j.department_id
LEFT JOIN designations des ON des.id = j.designation_id
LEFT JOIN business_units bu ON bu.id = j.business_unit_id
LEFT JOIN legal_entity le ON le.legal_entity_id = j.legal_entity_id
LEFT JOIN hrms_address loc ON loc.id = j.work_location_id`;

/** Collects bind parameters; returns the `$n` placeholder for each value. */
export class ParamBinder {
  readonly params: unknown[] = [];

  bind(value: unknown): string {
    this.params.push(value);
    return `$${this.params.length}`;
  }
}

/**
 * The WHERE conditions (company, filters, viewer scope) and optional
 * recursive CTE shared by every employee report. Every value is bound.
 */
export function buildEmployeeWhere(
  ctx: EmployeeQueryContext,
  binder: ParamBinder,
): { ctes: string[]; cte: string; where: string[] } {
  // $1 is always the company; scope subqueries reuse it.
  const company = binder.bind(ctx.companyId);
  const where = [`u.company_id = ${company}`, 'u.deleted_at IS NULL'];

  const { filters } = ctx;
  if (filters.statuses?.length)
    where.push(`u.active_status = ANY(${binder.bind(filters.statuses)})`);
  const idFilters = [
    ['j.department_id', filters.departments],
    ['j.business_unit_id', filters.businessUnits],
    ['j.legal_entity_id', filters.legalEntities],
    ['j.work_location_id', filters.locations],
  ] as const;
  for (const [column, filter] of idFilters) {
    const condition = idFilterSql(column, filter, binder);
    if (condition) where.push(condition);
  }

  const ctes: string[] = [];
  if (!ctx.scope.companyWide) {
    // Bound only when a scope uses it: Postgres rejects parameters it can't type.
    let viewer: string | undefined;
    const me = () => (viewer ??= binder.bind(ctx.viewerUserId));
    const allowed: string[] = [];
    if (ctx.scope.reportingTree) {
      ctes.push(`reporting_tree AS (
    SELECT jd.user_id FROM job_details jd
    WHERE jd.reporting_manager_user_id = ${me()} AND jd.deleted_at IS NULL
  UNION
    SELECT jd.user_id FROM job_details jd
    JOIN reporting_tree rt ON jd.reporting_manager_user_id = rt.user_id
    WHERE jd.deleted_at IS NULL
)`);
      allowed.push('u.user_id IN (SELECT user_id FROM reporting_tree)');
    }
    if (ctx.scope.headedDepartments) {
      allowed.push(
        `j.department_id IN (SELECT id FROM departments WHERE department_head_id = ${me()} AND company_id = ${company} AND deleted_at IS NULL)`,
      );
    }
    if (ctx.scope.headedBusinessUnits) {
      allowed.push(
        `j.business_unit_id IN (SELECT id FROM business_units WHERE user_head_id = ${me()} AND company_id = ${company} AND deleted_at IS NULL)`,
      );
    }
    // No scope at all must return nothing, never everything.
    where.push(allowed.length ? `(${allowed.join(' OR ')})` : 'FALSE');
  }
  return { ctes, cte: withClause(ctes), where };
}

/** Joins CTE definitions (`name AS (...)`) into one `WITH RECURSIVE` prefix, or ''. */
export function withClause(ctes: string[]): string {
  return ctes.length ? `WITH RECURSIVE ${ctes.join(',\n')}\n` : '';
}

/** `col = ANY(ids)`, `col IS NULL`, or both ORed; null when the filter is not set. */
function idFilterSql(
  column: string,
  filter: IdFilter<number | string> | undefined,
  binder: ParamBinder,
): string | null {
  if (!filter) return null;
  const parts: string[] = [];
  if (filter.ids.length) parts.push(`${column} = ANY(${binder.bind(filter.ids)})`);
  if (filter.unassigned) parts.push(`${column} IS NULL`);
  if (!parts.length) return null;
  return parts.length === 1 ? parts[0] : `(${parts.join(' OR ')})`;
}
