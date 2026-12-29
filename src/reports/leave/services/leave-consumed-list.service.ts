import { Injectable } from '@nestjs/common';
import type { SelectQueryBuilder } from 'typeorm';

import { LeaveLedgerTransactionType, LeaveTypeCalculatedIn } from 'src/common/enum';
import { DatabaseService } from 'src/database/database.service';
import { EmployeeLeaveLedgerEntity } from 'src/database/entities/employee-leave-ledger.entity';

import {
  LeaveConsumedFiltersDTO,
  LeaveConsumedRequestDTO,
  LeaveConsumedResponse,
  LeaveConsumedRowDTO,
} from '../dto/leave-consumed.dto';
import { applyHierarchyFilter } from '../filters/hierarchy.filter';
import { getBusinessUnitIds, getDepartmentIds, getLeaveTypeIds, getLocationIds, getSkip } from '../dto/filter-helpers';

@Injectable()
export class LeaveConsumedListService {
  constructor(private readonly _dbService: DatabaseService) {}

  async list(
    companyId: string,
    loginUserId: string,
    dto: LeaveConsumedRequestDTO,
  ): Promise<LeaveConsumedResponse> {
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
    dto: LeaveConsumedFiltersDTO,
  ): Promise<LeaveConsumedRowDTO[]> {
    const userIds = await this.pageUserIds(companyId, loginUserId, dto);
    if (!userIds.length) return [];
    return this.buildRows(companyId, loginUserId, dto, userIds);
  }

  private async countEmployees(
    companyId: string,
    loginUserId: string,
    dto: LeaveConsumedFiltersDTO,
  ): Promise<number> {
    const qb = this.baseLedgerQuery(companyId, loginUserId, dto).select(
      'COUNT(DISTINCT ll.user_id)',
      'cnt',
    );
    const raw = (await qb.getRawOne<{ cnt: string }>()) ?? { cnt: '0' };
    return Number(raw.cnt) || 0;
  }

  private async pageUserIds(
    companyId: string,
    loginUserId: string,
    dto: LeaveConsumedFiltersDTO,
    skip?: number,
    take?: number,
  ): Promise<string[]> {
    const qb = this.baseLedgerQuery(companyId, loginUserId, dto)
      .select('ll.user_id', 'user_id')
      .addSelect('MAX(ll.transaction_date)', 'latest')
      .groupBy('ll.user_id')
      .orderBy('latest', 'DESC');

    if (typeof skip === 'number') qb.offset(skip);
    if (typeof take === 'number') qb.limit(take);

    const rows = await qb.getRawMany<{ user_id: string }>();
    return rows.map((r) => r.user_id);
  }

  private async buildRows(
    companyId: string,
    loginUserId: string,
    dto: LeaveConsumedFiltersDTO,
    userIds: string[],
  ): Promise<LeaveConsumedRowDTO[]> {
    const qb = this.baseLedgerQuery(companyId, loginUserId, dto)
      .leftJoinAndSelect('ll.leaveType', 'lplt')
      .leftJoinAndSelect('lplt.leaveType', 'clt')
      .leftJoinAndSelect('ll.user', 'ul')
      .leftJoinAndSelect('ul.user_info', 'uli')
      .leftJoinAndSelect('ul.jobDetail', 'jdl')
      .leftJoinAndSelect('jdl.business_unit', 'bu')
      .leftJoinAndSelect('jdl.department', 'dept')
      .leftJoinAndSelect('jdl.designation', 'desig')
      .leftJoinAndSelect('jdl.work_location', 'loc')
      .leftJoinAndSelect('jdl.reportingManager', 'rm')
      .leftJoinAndSelect('rm.user_info', 'rmi')
      .andWhere('ll.user_id IN (:...userIds)', { userIds })
      .orderBy('ll.transaction_date', 'DESC');

    const ledgers = (await qb.getMany()) as EmployeeLeaveLedgerEntity[];

    const byUser = new Map<string, EmployeeLeaveLedgerEntity[]>();
    for (const l of ledgers) {
      const list = byUser.get(l.user_id) ?? [];
      list.push(l);
      byUser.set(l.user_id, list);
    }

    return userIds
      .map((uid) => byUser.get(uid))
      .filter((v): v is EmployeeLeaveLedgerEntity[] => Array.isArray(v) && v.length > 0)
      .map(mapRow);
  }

  private baseLedgerQuery(
    companyId: string,
    loginUserId: string,
    dto: LeaveConsumedFiltersDTO,
  ): SelectQueryBuilder<EmployeeLeaveLedgerEntity> {
    const qb = this._dbService
      .createQueryBuilder('EmployeeLeaveLedgerEntity', 'll')
      .innerJoin('ll.user', 'u')
      .innerJoin('u.jobDetail', 'jd')
      .leftJoin('u.user_info', 'ui')
      .innerJoin('ll.leaveType', 'lpt')
      .where('ll.transaction_type = :usedType', {
        usedType: LeaveLedgerTransactionType.USED,
      })
      .andWhere('u.company_id = :companyId', { companyId })
      .andWhere('lpt.company_leave_plan_id = :planId', {
        planId: dto.company_leave_plan_id,
      });

    const leaveTypeIds = getLeaveTypeIds(dto);
    if (leaveTypeIds.length) {
      qb.andWhere('lpt.leave_type_id IN (:...leaveTypeIds)', { leaveTypeIds });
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

    if (dto.from_date) {
      qb.andWhere('ll.transaction_date >= :fromDate', { fromDate: dto.from_date });
    }

    if (dto.to_date) {
      qb.andWhere('ll.transaction_date <= :toDate', { toDate: dto.to_date });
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

    return qb as SelectQueryBuilder<EmployeeLeaveLedgerEntity>;
  }
}

function mapRow(ledgers: EmployeeLeaveLedgerEntity[]): LeaveConsumedRowDTO {
  const first = ledgers[0];
  const user = first.user;
  const jd = user?.jobDetail;
  const rm = jd?.reportingManager;

  let daysTotal = 0;
  let hoursTotal = 0;
  for (const l of ledgers) {
    const amount = Math.abs(Number(l.days ?? 0));
    if (!Number.isFinite(amount)) continue;
    if (l.leaveType?.calculated_in === LeaveTypeCalculatedIn.HOURS) {
      hoursTotal += amount;
    } else {
      daysTotal += amount;
    }
  }

  return {
    employee_number: user?.emp_id ?? '',
    employee_name: fullName(user?.user_info?.first_name, user?.user_info?.last_name),
    job_title: jd?.designation?.name ?? '',
    business_unit: (jd?.business_unit as { name?: string } | undefined)?.name ?? '',
    department: jd?.department?.name ?? '',
    sub_department: '',
    location: locationLabel(jd?.work_location),
    reporting_manager: fullName(rm?.user_info?.first_name, rm?.user_info?.last_name),
    days_consumed: daysTotal.toFixed(2),
    hours_consumed: hoursTotal.toFixed(2),
  };
}

function fullName(first?: string | null, last?: string | null): string {
  return `${first ?? ''} ${last ?? ''}`.trim();
}

function locationLabel(loc?: { title?: string; city?: string } | null): string {
  if (!loc) return '';
  return loc.title || loc.city || '';
}
