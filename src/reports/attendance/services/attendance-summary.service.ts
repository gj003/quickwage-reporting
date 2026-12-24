import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import type { DataSource } from 'typeorm';
import {
  AttendanceSummaryFiltersDTO,
  AttendanceSummaryRequestDTO,
  AttendanceSummaryResponse,
  AttendanceSummaryRowDTO,
} from '../dto/attendance-summary.dto';
import { buildAttendanceSummaryQuery } from '../queries/attendance-summary.query';

interface RawRow {
  employee_number: string | null;
  employee_name: string | null;
  job_title: string | null;
  business_unit: string | null;
  department: string | null;
  sub_department: string | null;
  location: string | null;
  cost_center: string | null;
  reporting_manager: string | null;
  days_present: string | number;
  days_absent: string | number;
  break_duration: string | number;
  paid_leave_taken: string | number;
  unpaid_leave_taken: string | number;
  penalized_paid_leaves: string | number;
  penalized_unpaid_leaves: string | number;
  weekly_offs: string | number;
  holidays: string | number;
  worked_during_week_offs_or_holidays: string | number;
}

@Injectable()
export class AttendanceSummaryService {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  async list(
    companyId: string,
    loginUserId: string,
    dto: AttendanceSummaryRequestDTO,
  ): Promise<AttendanceSummaryResponse> {
    const q = buildAttendanceSummaryQuery({
      companyId,
      loginUserId,
      dto: {
        ...dto,
        page: dto.page,
        limit: dto.limit,
        skip: dto.skip,
        getDepartmentIds: dto.getDepartmentIds.bind(dto),
        getLocationIds: dto.getLocationIds.bind(dto),
        getBusinessUnitIds: dto.getBusinessUnitIds.bind(dto),
      } as unknown as AttendanceSummaryFiltersDTO & {
        from_date?: string;
        to_date?: string;
        page: number;
        limit: number;
        skip: number;
      },
      paginate: true,
    });

    const [rowsRaw, countRaw] = await Promise.all([
      this.dataSource.query(q.rows.sql, q.rows.params) as Promise<RawRow[]>,
      this.dataSource.query(q.count.sql, q.count.params) as Promise<{ total: number }[]>,
    ]);
    const total = Number(countRaw[0]?.total ?? 0);
    return {
      list: rowsRaw.map(mapRow),
      total,
      page: dto.page,
      limit: dto.limit,
      pages: Math.max(1, Math.ceil(total / dto.limit)),
    };
  }

  async listAll(
    companyId: string,
    loginUserId: string,
    dto: AttendanceSummaryFiltersDTO & { from_date?: string; to_date?: string },
  ): Promise<AttendanceSummaryRowDTO[]> {
    const q = buildAttendanceSummaryQuery({
      companyId,
      loginUserId,
      dto: { ...dto, page: 1, limit: 0, skip: 0 } as unknown as AttendanceSummaryFiltersDTO & {
        from_date?: string;
        to_date?: string;
        page: number;
        limit: number;
        skip: number;
      },
      paginate: false,
    });
    const rows = (await this.dataSource.query(q.rows.sql, q.rows.params)) as RawRow[];
    return rows.map(mapRow);
  }
}

function mapRow(r: RawRow): AttendanceSummaryRowDTO {
  return {
    employee_number: r.employee_number ?? '',
    employee_name: r.employee_name ?? '',
    job_title: r.job_title ?? '',
    business_unit: r.business_unit ?? '',
    department: r.department ?? '',
    sub_department: r.sub_department ?? '',
    location: r.location ?? '',
    cost_center: r.cost_center ?? '',
    reporting_manager: r.reporting_manager ?? '',
    days_present: num(r.days_present),
    days_absent: num(r.days_absent),
    break_duration: num(r.break_duration),
    paid_leave_taken: num(r.paid_leave_taken),
    unpaid_leave_taken: num(r.unpaid_leave_taken),
    penalized_paid_leaves: num(r.penalized_paid_leaves),
    penalized_unpaid_leaves: num(r.penalized_unpaid_leaves),
    weekly_offs: num(r.weekly_offs),
    holidays: num(r.holidays),
    worked_during_week_offs_or_holidays: num(r.worked_during_week_offs_or_holidays),
  };
}

function num(v: string | number | null | undefined): number {
  if (v === null || v === undefined) return 0;
  const n = typeof v === 'number' ? v : Number(v);
  return Number.isFinite(n) ? n : 0;
}
