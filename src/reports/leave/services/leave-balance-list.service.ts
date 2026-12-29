import { Injectable } from '@nestjs/common';
import type { SelectQueryBuilder } from 'typeorm';

import { DatabaseService } from 'src/database/database.service';
import { EmployeeLeaveBalanceEntity } from 'src/database/entities/employee-leave-balance.entity';

import {
  getBusinessUnitIds,
  getDepartmentIds,
  getLocationIds,
  getSkip,
} from '../dto/filter-helpers';
import {
  LeaveBalanceFiltersDTO,
  LeaveBalanceLeaveTypeDTO,
  LeaveBalanceRequestDTO,
  LeaveBalanceResponse,
  LeaveBalanceRowDTO,
} from '../dto/leave-balance.dto';
import { applyHierarchyFilter } from '../filters/hierarchy.filter';

@Injectable()
export class LeaveBalanceListService {
  constructor(private readonly _dbService: DatabaseService) {}

  async list(
    companyId: string,
    loginUserId: string,
    dto: LeaveBalanceRequestDTO,
  ): Promise<LeaveBalanceResponse> {
    const total = await this.countEmployees(companyId, loginUserId, dto);

    if (total === 0) {
      return {
        list: [],
        total: 0,
        page: dto.page,
        limit: dto.limit,
        pages: 1,
      };
    }

    const userIds = await this.pageUserIds(companyId, loginUserId, dto, getSkip(dto), dto.limit);
    const list = userIds.length ? await this.buildRows(companyId, loginUserId, dto, userIds) : [];

    return {
      list,
      total,
      page: dto.page,
      limit: dto.limit,
      pages: Math.max(1, Math.ceil(total / dto.limit)),
    };
  }

  async listAll(
    companyId: string,
    loginUserId: string,
    dto: LeaveBalanceFiltersDTO,
  ): Promise<LeaveBalanceRowDTO[]> {
    const userIds = await this.pageUserIds(companyId, loginUserId, dto);
    if (!userIds.length) return [];
    return this.buildRows(companyId, loginUserId, dto, userIds);
  }

  private async countEmployees(
    companyId: string,
    loginUserId: string,
    dto: LeaveBalanceFiltersDTO,
  ): Promise<number> {
    const qb = this.baseBalanceQuery(companyId, loginUserId, dto).select(
      'COUNT(DISTINCT elb.user_id)',
      'cnt',
    );
    const raw = (await qb.getRawOne<{ cnt: string }>()) ?? { cnt: '0' };
    return Number(raw.cnt) || 0;
  }

  private async pageUserIds(
    companyId: string,
    loginUserId: string,
    dto: LeaveBalanceFiltersDTO,
    skip?: number,
    take?: number,
  ): Promise<string[]> {
    const qb = this.baseBalanceQuery(companyId, loginUserId, dto)
      .select('elb.user_id', 'user_id')
      .addSelect('MAX(elb.updated_at)', 'latest')
      .groupBy('elb.user_id')
      .orderBy('latest', 'DESC');

    if (typeof skip === 'number') qb.offset(skip);
    if (typeof take === 'number') qb.limit(take);

    const rows = await qb.getRawMany<{ user_id: string }>();
    return rows.map((r) => r.user_id);
  }

  private async buildRows(
    companyId: string,
    loginUserId: string,
    dto: LeaveBalanceFiltersDTO,
    userIds: string[],
  ): Promise<LeaveBalanceRowDTO[]> {
    const qb = this.baseBalanceQuery(companyId, loginUserId, dto)
      .leftJoinAndSelect('elb.leavePlanLeaveType', 'lplt')
      .leftJoinAndSelect('lplt.leaveType', 'clt')
      .leftJoinAndSelect('elb.leaveCycle', 'lc')
      .leftJoinAndSelect('elb.user', 'ul')
      .leftJoinAndSelect('ul.user_info', 'uli')
      .leftJoinAndSelect('ul.jobDetail', 'jdl')
      .leftJoinAndSelect('jdl.business_unit', 'bu')
      .leftJoinAndSelect('jdl.department', 'dept')
      .leftJoinAndSelect('jdl.designation', 'desig')
      .leftJoinAndSelect('jdl.work_location', 'loc')
      .leftJoinAndSelect('jdl.reportingManager', 'rm')
      .leftJoinAndSelect('rm.user_info', 'rmi')
      .andWhere('elb.user_id IN (:...userIds)', { userIds })
      .orderBy('elb.user_id', 'ASC');

    const balances = (await qb.getMany()) as EmployeeLeaveBalanceEntity[];

    const byUser = new Map<string, EmployeeLeaveBalanceEntity[]>();
    for (const b of balances) {
      const list = byUser.get(b.user_id) ?? [];
      list.push(b);
      byUser.set(b.user_id, list);
    }

    return userIds
      .map((uid) => byUser.get(uid))
      .filter((v): v is EmployeeLeaveBalanceEntity[] => Array.isArray(v) && v.length > 0)
      .map(mapRow);
  }

  private baseBalanceQuery(
    companyId: string,
    loginUserId: string,
    dto: LeaveBalanceFiltersDTO,
  ): SelectQueryBuilder<EmployeeLeaveBalanceEntity> {
    const qb = this._dbService
      .createQueryBuilder('EmployeeLeaveBalanceEntity', 'elb')
      .innerJoin('elb.user', 'u')
      .innerJoin('u.jobDetail', 'jd')
      .leftJoin('u.user_info', 'ui')
      .innerJoin('elb.leavePlanLeaveType', 'lpt')
      .innerJoin('elb.leaveCycle', 'lc0')
      .where('u.company_id = :companyId', { companyId })
      .andWhere('lpt.company_leave_plan_id = :planId', {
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
      qb.andWhere('lc0.end_date >= :fromDate', { fromDate: dto.from_date });
    }

    if (dto.to_date) {
      qb.andWhere('lc0.start_date <= :toDate', { toDate: dto.to_date });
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

    return qb as SelectQueryBuilder<EmployeeLeaveBalanceEntity>;
  }
}

function mapRow(balances: EmployeeLeaveBalanceEntity[]): LeaveBalanceRowDTO {
  const first = balances[0];
  const user = first.user;
  const jd = user?.jobDetail;
  const rm = jd?.reportingManager;

  const leave_types: LeaveBalanceLeaveTypeDTO[] = balances.map((b) => {
    const lpt = b.leavePlanLeaveType;
    return {
      leave_type_name: lpt?.leaveType?.leave_type_name ?? '',
      available_days: b.available_days,
      used_days: b.used_days,
      pending_days: b.pending_days,
      unit: lpt?.calculated_in ?? '',
    };
  });

  return {
    employee_number: user?.emp_id ?? '',
    employee_name: fullName(user?.user_info?.first_name, user?.user_info?.last_name),
    job_title: jd?.designation?.name ?? '',
    business_unit: (jd?.business_unit as { name?: string } | undefined)?.name ?? '',
    department: jd?.department?.name ?? '',
    sub_department: '',
    location: locationLabel(jd?.work_location),
    reporting_manager: fullName(rm?.user_info?.first_name, rm?.user_info?.last_name),
    leave_types,
  };
}

function fullName(first?: string | null, last?: string | null): string {
  return `${first ?? ''} ${last ?? ''}`.trim();
}

function locationLabel(loc?: { title?: string; city?: string } | null): string {
  if (!loc) return '';
  return loc.title || loc.city || '';
}
