import { Injectable } from '@nestjs/common';
import type { SelectQueryBuilder } from 'typeorm';

import { LeaveStatus, LeaveTypeCalculatedIn } from 'src/common/enum';
import { DatabaseService } from 'src/database/database.service';
import { LeaveApplicationEntity } from 'src/database/entities/leave-application.entity';

import {
  HourlyLeaveRequestFiltersDTO,
  HourlyLeaveRequestRequestDTO,
  HourlyLeaveRequestResponse,
  HourlyLeaveRequestRowDTO,
} from '../dto/hourly-leave-request.dto';
import { applyHierarchyFilter } from '../filters/hierarchy.filter';
import { getBusinessUnitIds, getCostCenters, getDepartmentIds, getLeaveStatuses, getLeaveTypeIds, getLocationIds, getSkip } from '../dto/filter-helpers';

@Injectable()
export class HourlyLeaveRequestListService {
  constructor(private readonly _dbService: DatabaseService) {}

  async list(
    companyId: string,
    loginUserId: string,
    dto: HourlyLeaveRequestRequestDTO,
  ): Promise<HourlyLeaveRequestResponse> {
    const qb = this.buildBaseQuery(companyId, loginUserId, dto).orderBy('la.created_at', 'DESC');
    const applications = (await qb.getMany()) as LeaveApplicationEntity[];

    const rows = applications.flatMap(expandDaily);
    const total = rows.length;
    const start = getSkip(dto);
    const page = rows.slice(start, start + dto.limit);

    return {
      list: page,
      total,
      page: dto.page,
      limit: dto.limit,
      pages: Math.max(1, Math.ceil(total / dto.limit)),
    };
  }

  async listAll(
    companyId: string,
    loginUserId: string,
    dto: HourlyLeaveRequestFiltersDTO,
  ): Promise<HourlyLeaveRequestRowDTO[]> {
    const qb = this.buildBaseQuery(companyId, loginUserId, dto).orderBy('la.created_at', 'DESC');
    const applications = (await qb.getMany()) as LeaveApplicationEntity[];
    return applications.flatMap(expandDaily);
  }

  private buildBaseQuery(
    companyId: string,
    loginUserId: string,
    dto: HourlyLeaveRequestFiltersDTO,
  ): SelectQueryBuilder<LeaveApplicationEntity> {
    const qb = this._dbService
      .createQueryBuilder('LeaveApplicationEntity', 'la')
      .leftJoinAndSelect('la.user', 'u')
      .leftJoinAndSelect('u.user_info', 'ui')
      .leftJoinAndSelect('u.jobDetail', 'jd')
      .leftJoinAndSelect('jd.business_unit', 'bu')
      .leftJoinAndSelect('jd.department', 'dept')
      .leftJoinAndSelect('jd.designation', 'desig')
      .leftJoinAndSelect('jd.work_location', 'loc')
      .leftJoinAndSelect('jd.reportingManager', 'rm')
      .leftJoinAndSelect('rm.user_info', 'rmi')
      .leftJoinAndSelect('la.leave_type', 'lplt')
      .leftJoinAndSelect('lplt.leaveType', 'clt')
      .leftJoinAndSelect('la.approvals', 'appr')
      .leftJoinAndSelect('appr.approver', 'apprUser')
      .leftJoinAndSelect('apprUser.user_info', 'apprUi')
      .where('u.company_id = :companyId', { companyId })
      .andWhere('lplt.company_leave_plan_id = :planId', {
        planId: dto.company_leave_plan_id,
      })
      .andWhere('lplt.calculated_in = :calculatedIn', {
        calculatedIn: LeaveTypeCalculatedIn.HOURS,
      });

    const leaveTypeIds = getLeaveTypeIds(dto);
    if (leaveTypeIds.length) {
      qb.andWhere('clt.leave_type_id IN (:...leaveTypeIds)', { leaveTypeIds });
    }

    const statuses = getLeaveStatuses(dto);
    if (statuses.length) {
      qb.andWhere('la.status IN (:...statuses)', { statuses });
    }

    const businessUnitIds = getBusinessUnitIds(dto);
    if (businessUnitIds.length) {
      qb.andWhere('jd.business_unit_id IN (:...businessUnitIds)', { businessUnitIds });
    }

    const departmentIds = getDepartmentIds(dto);
    if (departmentIds.length) {
      qb.andWhere('jd.department_id IN (:...departmentIds)', { departmentIds });
    }

    const locationIds = getLocationIds(dto);
    if (locationIds.length) {
      qb.andWhere('jd.work_location_id IN (:...locationIds)', { locationIds });
    }

    const costCenters = getCostCenters(dto);
    if (costCenters.length) {
      qb.andWhere('jd.cost_center IN (:...costCenters)', { costCenters });
    }

    if (dto.from_date) {
      qb.andWhere('la.end_date >= :fromDate', { fromDate: dto.from_date });
    }

    if (dto.to_date) {
      qb.andWhere('la.start_date <= :toDate', { toDate: dto.to_date });
    }

    if (dto.search) {
      qb.andWhere(
        '(ui.first_name ILIKE :search OR ui.last_name ILIKE :search OR u.emp_id ILIKE :search OR u.email ILIKE :search)',
        { search: `%${dto.search}%` },
      );
    }

    applyHierarchyFilter(qb, {
      jobDetailAlias: 'jd',
      hierarchy: dto.hierarchy,
      loginUserId,
    });

    return qb as SelectQueryBuilder<LeaveApplicationEntity>;
  }
}

function expandDaily(la: LeaveApplicationEntity): HourlyLeaveRequestRowDTO[] {
  const user = la.user;
  const jd = user?.jobDetail;
  const rm = jd?.reportingManager;

  const requester = (() => {
    const approvals = la.approvals ?? [];
    const self = approvals.find((a) => a.criteria_type === 'SELF')?.approver;
    if (self) return fullName(self.user_info?.first_name, self.user_info?.last_name);
    return fullName(user?.user_info?.first_name, user?.user_info?.last_name);
  })();

  const totalHours = Number(la.requested_days ?? 0);
  const dates = enumerateDates(la.start_date, la.end_date);
  const perDay = dates.length > 0 ? totalHours / dates.length : 0;

  const base = {
    employee_number: user?.emp_id ?? '',
    employee_name: fullName(user?.user_info?.first_name, user?.user_info?.last_name),
    job_title: jd?.designation?.name ?? '',
    business_unit: (jd?.business_unit as { name?: string } | undefined)?.name ?? '',
    department: jd?.department?.name ?? '',
    sub_department: '',
    location: locationLabel(jd?.work_location),
    cost_center: jd?.cost_center ?? '',
    reporting_manager: fullName(rm?.user_info?.first_name, rm?.user_info?.last_name),
    leave_type: la.leave_type?.leaveType?.leave_type_name ?? '',
    total_duration: formatNumber(totalHours),
    requested_on: dateOnly(la.created_at),
    requested_by: requester,
    status: (la.status ?? LeaveStatus.PENDING) as string,
  };

  if (dates.length === 0) {
    return [{ ...base, date: dateOnly(la.start_date), leave_hours: formatNumber(totalHours) }];
  }

  return dates.map((date) => ({
    ...base,
    date,
    leave_hours: formatNumber(perDay),
  }));
}

function enumerateDates(start: Date | string, end: Date | string): string[] {
  const s = toDate(start);
  const e = toDate(end);
  if (!s || !e) return [];
  const out: string[] = [];
  for (let d = new Date(s); d.getTime() <= e.getTime(); d.setUTCDate(d.getUTCDate() + 1)) {
    out.push(d.toISOString().slice(0, 10));
  }
  return out;
}

function toDate(value: unknown): Date | null {
  if (!value) return null;
  const d = value instanceof Date ? new Date(value) : new Date(value as string);
  if (Number.isNaN(d.getTime())) return null;
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
}

function fullName(first?: string | null, last?: string | null): string {
  return `${first ?? ''} ${last ?? ''}`.trim();
}

function locationLabel(loc?: { title?: string; city?: string } | null): string {
  if (!loc) return '';
  return loc.title || loc.city || '';
}

function dateOnly(value: unknown): string {
  if (!value) return '';
  const d = value instanceof Date ? value : new Date(value as string);
  return Number.isNaN(d.getTime()) ? '' : d.toISOString().slice(0, 10);
}

function formatNumber(n: number): string {
  if (!Number.isFinite(n)) return '0';
  return (Math.round(n * 100) / 100).toString();
}
