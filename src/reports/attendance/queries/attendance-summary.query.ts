import { HierarchyFilter } from '../../leave/filters/hierarchy.filter';
import type { AttendanceSummaryFiltersDTO } from '../dto/attendance-summary.dto';

export interface BuiltQuery {
  rows: { sql: string; params: unknown[] };
  count: { sql: string; params: unknown[] };
}

export interface BuildArgs {
  companyId: string;
  loginUserId: string;
  dto: AttendanceSummaryFiltersDTO & {
    from_date?: string;
    to_date?: string;
    page: number;
    limit: number;
    skip: number;
  };
  paginate: boolean;
}

export function buildAttendanceSummaryQuery({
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
  // Period start/end — default to today if not given, but caller should supply them.
  const periodStart = dto.from_date ?? new Date().toISOString().slice(0, 10);
  const periodEnd = dto.to_date ?? periodStart;
  const pStart = push(periodStart);
  const pEnd = push(periodEnd);

  const where: string[] = [`u.company_id = ${pCompany}`, `u.deleted_at IS NULL`];

  const deptIds = dto.getDepartmentIds();
  if (deptIds.length) {
    where.push(`jd.department_id = ANY(${push(deptIds)})`);
  }
  const locIds = dto.getLocationIds();
  if (locIds.length) {
    where.push(`jd.work_location_id = ANY(${push(locIds)})`);
  }
  const buIds = dto.getBusinessUnitIds();
  if (buIds.length) {
    where.push(`jd.business_unit_id = ANY(${push(buIds)})`);
  }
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
                 CONCAT_WS(' ', mgr_ui.first_name, mgr_ui.last_name)) AS reporting_manager,
        jd.work_location_id,
        u.company_id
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

      COALESCE((
        SELECT SUM(CASE a.status
                     WHEN 'PRESENT'  THEN 1
                     WHEN 'HALF_DAY' THEN 0.5
                     WHEN 'LATE'     THEN 1
                     ELSE 0 END)
        FROM attendance a
        WHERE a.user_id = e.user_id
          AND a.attendance_date BETWEEN ${pStart} AND ${pEnd}
          AND a.deleted_at IS NULL
      ), 0) AS days_present,

      COALESCE((
        SELECT COUNT(*) FROM attendance a
        WHERE a.user_id = e.user_id
          AND a.attendance_date BETWEEN ${pStart} AND ${pEnd}
          AND a.status = 'ABSENT'
          AND a.deleted_at IS NULL
      ), 0) AS days_absent,

      COALESCE((
        SELECT SUM(a.break_taken) FROM attendance a
        WHERE a.user_id = e.user_id
          AND a.attendance_date BETWEEN ${pStart} AND ${pEnd}
          AND a.deleted_at IS NULL
      ), 0) AS break_duration,

      COALESCE((
        SELECT SUM(LEAST(la.end_date, ${pEnd}) - GREATEST(la.start_date, ${pStart}) + 1)
        FROM user_leave_applications la
        JOIN leave_plan_leave_types lplt ON lplt.leave_plan_leave_type_id = la.leave_plan_leave_type_id
        JOIN company_leave_types    clt  ON clt.leave_type_id            = lplt.leave_type_id
        WHERE la.user_id    = e.user_id
          AND la.status     = 'APPROVED'
          AND la.deleted_at IS NULL
          AND clt.category <> 'UNPAID'
          AND la.start_date <= ${pEnd}
          AND la.end_date   >= ${pStart}
      ), 0) AS paid_leave_taken,

      COALESCE((
        SELECT SUM(LEAST(la.end_date, ${pEnd}) - GREATEST(la.start_date, ${pStart}) + 1)
        FROM user_leave_applications la
        JOIN leave_plan_leave_types lplt ON lplt.leave_plan_leave_type_id = la.leave_plan_leave_type_id
        JOIN company_leave_types    clt  ON clt.leave_type_id            = lplt.leave_type_id
        WHERE la.user_id    = e.user_id
          AND la.status     = 'APPROVED'
          AND la.deleted_at IS NULL
          AND clt.category  = 'UNPAID'
          AND la.start_date <= ${pEnd}
          AND la.end_date   >= ${pStart}
      ), 0) AS unpaid_leave_taken,

      COALESCE((
        SELECT COUNT(*)
        FROM attendance_penalizations ap
        LEFT JOIN leave_plan_leave_types lplt ON lplt.leave_plan_leave_type_id = ap.leave_plan_leave_type_id
        LEFT JOIN company_leave_types    clt  ON clt.leave_type_id            = lplt.leave_type_id
        WHERE ap.user_id    = e.user_id
          AND ap.company_id = ${pCompany}
          AND ap.status     = 'ACTIVE'
          AND ap.deleted_at IS NULL
          AND ap.incident_date BETWEEN ${pStart} AND ${pEnd}
          AND (clt.category IS NULL OR clt.category <> 'UNPAID')
      ), 0) AS penalized_paid_leaves,

      COALESCE((
        SELECT COUNT(*)
        FROM attendance_penalizations ap
        JOIN leave_plan_leave_types lplt ON lplt.leave_plan_leave_type_id = ap.leave_plan_leave_type_id
        JOIN company_leave_types    clt  ON clt.leave_type_id            = lplt.leave_type_id
        WHERE ap.user_id    = e.user_id
          AND ap.company_id = ${pCompany}
          AND ap.status     = 'ACTIVE'
          AND ap.deleted_at IS NULL
          AND ap.incident_date BETWEEN ${pStart} AND ${pEnd}
          AND clt.category  = 'UNPAID'
      ), 0) AS penalized_unpaid_leaves,

      COALESCE((
        SELECT COUNT(*) FROM attendance a
        WHERE a.user_id = e.user_id
          AND a.attendance_date BETWEEN ${pStart} AND ${pEnd}
          AND a.status = 'WEEKEND'
          AND a.deleted_at IS NULL
      ), 0) AS weekly_offs,

      COALESCE((
        SELECT COUNT(*)
        FROM company_holidays ch
        WHERE ch.company_id = ${pCompany}
          AND ch.deleted_at IS NULL
          AND ch.date BETWEEN ${pStart} AND ${pEnd}
      ), 0) AS holidays,

      COALESCE((
        SELECT COUNT(*) FROM attendance a
        WHERE a.user_id = e.user_id
          AND a.attendance_date BETWEEN ${pStart} AND ${pEnd}
          AND a.deleted_at IS NULL
          AND a."checkIn" IS NOT NULL
          AND (
                a.status = 'WEEKEND'
             OR EXISTS (
                  SELECT 1 FROM company_holidays ch
                  WHERE ch.company_id = ${pCompany}
                    AND ch.date       = a.attendance_date
                    AND ch.deleted_at IS NULL
                )
              )
      ), 0) AS worked_during_week_offs_or_holidays
    FROM emp e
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
