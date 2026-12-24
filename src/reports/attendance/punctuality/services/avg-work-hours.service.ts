import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import type { DataSource } from 'typeorm';
import {
  AvgWorkHoursFiltersDTO,
  AvgWorkHoursRequestDTO,
  AvgWorkHoursResponse,
  AvgWorkHoursRowDTO,
} from '../dto/avg-work-hours.dto';
import { buildAvgWorkHoursQuery } from '../queries/avg-work-hours.query';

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
  avg_effective_hours: string | number | null;
  avg_total_hours: string | number | null;
  no_of_working_days: string | number | null;
}

type Filters = AvgWorkHoursFiltersDTO & {
  from_date?: string;
  to_date?: string;
  page: number;
  limit: number;
  skip: number;
};

@Injectable()
export class AvgWorkHoursService {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  async list(
    companyId: string,
    loginUserId: string,
    dto: AvgWorkHoursRequestDTO,
  ): Promise<AvgWorkHoursResponse> {
    const q = buildAvgWorkHoursQuery({
      companyId,
      loginUserId,
      dto: dto as unknown as Filters,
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
    dto: AvgWorkHoursFiltersDTO & { from_date?: string; to_date?: string },
  ): Promise<AvgWorkHoursRowDTO[]> {
    const q = buildAvgWorkHoursQuery({
      companyId,
      loginUserId,
      dto: { ...dto, page: 1, limit: 0, skip: 0 } as unknown as Filters,
      paginate: false,
    });
    const rows = (await this.dataSource.query(q.rows.sql, q.rows.params)) as RawRow[];
    return rows.map(mapRow);
  }
}

function mapRow(r: RawRow): AvgWorkHoursRowDTO {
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
    avg_effective_hours: num(r.avg_effective_hours),
    avg_total_hours: num(r.avg_total_hours),
    no_of_working_days: num(r.no_of_working_days),
  };
}

function num(v: string | number | null | undefined): number {
  if (v === null || v === undefined) return 0;
  const n = typeof v === 'number' ? v : Number(v);
  return Number.isFinite(n) ? n : 0;
}
