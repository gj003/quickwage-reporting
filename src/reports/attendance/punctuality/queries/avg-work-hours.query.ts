import { HierarchyFilter } from '../../../leave/filters/hierarchy.filter';
import type { AvgWorkHoursFiltersDTO } from '../dto/avg-work-hours.dto';

export interface BuiltQuery {
  rows: { sql: string; params: unknown[] };
  count: { sql: string; params: unknown[] };
}

export interface BuildArgs {
  companyId: string;
  loginUserId: string;
  dto: AvgWorkHoursFiltersDTO & {
    from_date?: string;
    to_date?: string;
    page: number;
    limit: number;
    skip: number;
  };
  paginate: boolean;
}

export function buildAvgWorkHoursQuery({
  companyId,
  loginUserId,
  dto,
  paginate,
}: BuildArgs): BuiltQuery {
  const params: unknown[] = [];
  const push = (v: unknown): string => {
    params.push(v);
    return `$${params.length}`;
  };

  const pCompany = push(companyId);
  const today = new Date().toISOString().slice(0, 10);
  const pStart = push(dto.from_date ?? today);
  const pEnd = push(dto.to_date ?? dto.from_date ?? today);

  const where: string[] = [`u.company_id = ${pCompany}`, `u.deleted_at IS NULL`];

  const buIds = dto.getBusinessUnitIds();
  if (buIds.length) where.push(`jd.business_unit_id = ANY(${push(buIds)})`);

  const deptIds = dto.getDepartmentIds();
  if (deptIds.length) where.push(`jd.department_id = ANY(${push(deptIds)})`);

  const locIds = dto.getLocationIds();
  if (locIds.length) where.push(`jd.work_location_id = ANY(${push(locIds)})`);

  const ccIds = dto.getCostCenterIds();
  if (ccIds.length) where.push(`dept.cost_center_id = ANY(${push(ccIds)})`);

  if (dto.search) {
    const pSearch = push(`%${dto.search}%`);
    where.push(
      `(ui.first_name ILIKE ${pSearch} OR ui.last_name ILIKE ${pSearch} OR u.emp_id ILIKE ${pSearch} OR u.email ILIKE ${pSearch})`,
    );
  }
  if (dto.hierarchy === HierarchyFilter.DIRECT) {
    where.push(`jd.reporting_manager_user_id = ${push(loginUserId)}`);
  } else if (dto.hierarchy === HierarchyFilter.INDIRECT) {
    const pLogin = push(loginUserId);
    where.push(
      `EXISTS (SELECT 1 FROM job_details rmjd WHERE rmjd.user_id = jd.reporting_manager_user_id AND rmjd.reporting_manager_user_id = ${pLogin})`,
    );
  }

  const whereSql = where.join('\n    AND ');

  const empCte = `
    emp AS (
      SELECT
        u.user_id,
        u.emp_id                                                    AS employee_number,
        COALESCE(ui.display_name,
                 CONCAT_WS(' ', ui.first_name, ui.last_name))       AS employee_name,
        desig.name                                                  AS job_title,
        bu.name                                                     AS business_unit,
        dept.name                                                   AS department,
        NULL::varchar                                               AS sub_department,
        loc.title                                                   AS location,
        cc.name                                                     AS cost_center,
        COALESCE(mgr_ui.display_name,
                 CONCAT_WS(' ', mgr_ui.first_name, mgr_ui.last_name)) AS reporting_manager
      FROM "user" u
      LEFT JOIN user_info      ui      ON ui.user_id = u.user_id
      LEFT JOIN job_details    jd      ON jd.user_id = u.user_id
      LEFT JOIN designations   desig   ON desig.id   = jd.designation_id
      LEFT JOIN business_units bu      ON bu.id      = jd.business_unit_id
      LEFT JOIN departments    dept    ON dept.id    = jd.department_id
      LEFT JOIN cost_centers   cc      ON cc.id      = dept.cost_center_id
      LEFT JOIN hrms_addresses loc     ON loc.id     = jd.work_location_id
      LEFT JOIN "user"         mgr     ON mgr.user_id    = jd.reporting_manager_user_id
      LEFT JOIN user_info      mgr_ui  ON mgr_ui.user_id = mgr.user_id
      WHERE ${whereSql}
    )
  `;

  const rowsSelect = `
    SELECT
      e.employee_number,
      e.employee_name,
      e.job_title,
      e.business_unit,
      e.department,
      e.sub_department,
      e.location,
      e.cost_center,
      e.reporting_manager,
      COALESCE(ag.avg_effective_hours, 0)::float AS avg_effective_hours,
      COALESCE(ag.avg_total_hours, 0)::float     AS avg_total_hours,
      COALESCE(ag.no_of_working_days, 0)::int    AS no_of_working_days
    FROM emp e
    LEFT JOIN LATERAL (
      SELECT
        AVG(a.effective_hours) AS avg_effective_hours,
        AVG(a.gross_hours)     AS avg_total_hours,
        COUNT(*)               AS no_of_working_days
      FROM attendance a
      WHERE a.user_id = e.user_id
        AND a.attendance_date BETWEEN ${pStart} AND ${pEnd}
        AND a.deleted_at IS NULL
        AND a.status IN ('PRESENT', 'HALF_DAY', 'LATE')
    ) ag ON TRUE
    ORDER BY e.employee_name
  `;

  let rowsSql = `WITH ${empCte}\n${rowsSelect}`;
  const countParams = [...params];
  const countSql = `WITH ${empCte}\nSELECT COUNT(*)::int AS total FROM emp`;

  if (paginate) {
    const pLimit = push(dto.limit);
    const pOffset = push(dto.skip);
    rowsSql += `\nLIMIT ${pLimit} OFFSET ${pOffset}`;
  }

  return {
    rows: { sql: rowsSql, params },
    count: { sql: countSql, params: countParams },
  };
}
