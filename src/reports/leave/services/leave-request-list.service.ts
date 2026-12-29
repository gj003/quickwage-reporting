import { Injectable } from '@nestjs/common';
import type { SelectQueryBuilder } from 'typeorm';

import { LeaveDayType, LeaveStatus } from 'src/common/enum';
import { DatabaseService } from 'src/database/database.service';
import { LeaveApplicationEntity } from 'src/database/entities/leave-application.entity';

import {
  LeaveRequestFiltersDTO,
  LeaveRequestRequestDTO,
  LeaveRequestResponse,
  LeaveRequestRowDTO,
} from '../dto/leave-request.dto';
import { applyHierarchyFilter } from '../filters/hierarchy.filter';
import { getBusinessUnitIds, getDepartmentIds, getLocationIds, getSkip } from '../dto/filter-helpers';

@Injectable()
export class LeaveRequestListService {
  constructor(private readonly _dbService: DatabaseService) {}

  async list(
    companyId: string,
    loginUserId: string,
    dto: LeaveRequestRequestDTO,
  ): Promise<LeaveRequestResponse> {
    const qb = this.buildBaseQuery(companyId, loginUserId, dto)
      .orderBy('la.created_at', 'DESC')
      .skip(getSkip(dto))
      .take(dto.limit);

    const [rows, total] = (await qb.getManyAndCount()) as [LeaveApplicationEntity[], number];

    return {
      list: rows.map(mapRow),
      total,
      page: dto.page,
      limit: dto.limit,
      pages: Math.max(1, Math.ceil(total / dto.limit)),
    };
  }

  async listAll(
    companyId: string,
    loginUserId: string,
    dto: LeaveRequestFiltersDTO,
  ): Promise<LeaveRequestRowDTO[]> {
    const qb = this.buildBaseQuery(companyId, loginUserId, dto).orderBy('la.created_at', 'DESC');
    const rows = (await qb.getMany()) as LeaveApplicationEntity[];
    return rows.map(mapRow);
  }

  private buildBaseQuery(
    companyId: string,
    loginUserId: string,
    dto: LeaveRequestFiltersDTO,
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
      });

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

function mapRow(la: LeaveApplicationEntity): LeaveRequestRowDTO {
  const user = la.user;
  const jd = user?.jobDetail;
  const rm = jd?.reportingManager;
  const approvals = la.approvals ?? [];
  const sorted = [...approvals].sort((a, b) => +new Date(b.created_at) - +new Date(a.created_at));
  const latest = sorted[0];
  const latestNegative = sorted.find(
    (a) =>
      a.approval_status === LeaveStatus.REJECTED || a.approval_status === LeaveStatus.CANCELLED,
  );
  const nextApprover = approvals
    .filter((a) => a.approval_status === LeaveStatus.PENDING)
    .sort((a, b) => (a.approlval_step ?? 0) - (b.approlval_step ?? 0))[0]?.approver;

  const requester = (() => {
    const self = approvals.find((a) => a.criteria_type === 'SELF')?.approver;
    if (self) return fullName(self.user_info?.first_name, self.user_info?.last_name);
    return fullName(user?.user_info?.first_name, user?.user_info?.last_name);
  })();

  return {
    employee_number: user?.emp_id ?? '',
    employee_name: fullName(user?.user_info?.first_name, user?.user_info?.last_name),
    job_title: jd?.designation?.name ?? '',
    business_unit: (jd?.business_unit as { name?: string } | undefined)?.name ?? '',
    department: jd?.department?.name ?? '',
    sub_department: '',
    location: locationLabel(jd?.work_location),
    reporting_manager: fullName(rm?.user_info?.first_name, rm?.user_info?.last_name),
    leave_type: la.leave_type?.leaveType?.leave_type_name ?? '',
    from_date: dateOnly(la.start_date),
    from_session: sessionOf(la.leave_day_type, 'from'),
    to_date: dateOnly(la.end_date),
    to_session: sessionOf(la.leave_day_type, 'to'),
    total_duration: la.requested_days ?? '',
    unit: la.leave_type?.calculated_in ?? '',
    requested_on: dateOnly(la.created_at),
    requested_by: requester,
    remarks: la.reason ?? '',
    cancellation_or_rejection_reason: latestNegative?.remark ?? '',
    status: la.status ?? '',
    last_action_taken_by: fullName(
      latest?.approver?.user_info?.first_name,
      latest?.approver?.user_info?.last_name,
    ),
    last_action_taken_on: latest?.created_at ? dateOnly(latest.created_at) : '',
    next_approver: fullName(
      nextApprover?.user_info?.first_name,
      nextApprover?.user_info?.last_name,
    ),
  };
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

function sessionOf(dayType: LeaveDayType | undefined, end: 'from' | 'to'): string {
  if (!dayType || dayType === LeaveDayType.FULL) return 'FULL';
  if (end === 'from') {
    return dayType === LeaveDayType.SECOND_HALF ? 'SECOND_HALF' : 'FIRST_HALF';
  }
  return dayType === LeaveDayType.FIRST_HALF ? 'FIRST_HALF' : 'SECOND_HALF';
}
