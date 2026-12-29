import { Injectable } from '@nestjs/common';
import type { SelectQueryBuilder } from 'typeorm';

import { LeaveLedgerTransactionType } from 'src/common/enum';
import { DatabaseService } from 'src/database/database.service';
import { EmployeeLeaveBalanceEntity } from 'src/database/entities/employee-leave-balance.entity';
import { EmployeeLeaveLedgerEntity } from 'src/database/entities/employee-leave-ledger.entity';

import {
  LeaveOpeningClosingFiltersDTO,
  LeaveOpeningClosingLeaveTypeDTO,
  LeaveOpeningClosingRequestDTO,
  LeaveOpeningClosingResponse,
  LeaveOpeningClosingRowDTO,
} from '../dto/leave-opening-closing.dto';
import { applyHierarchyFilter } from '../filters/hierarchy.filter';
import { getBusinessUnitIds, getDepartmentIds, getLocationIds, getSkip } from '../dto/filter-helpers';

@Injectable()
export class LeaveOpeningClosingListService {
  constructor(private readonly _dbService: DatabaseService) {}

  async list(
    companyId: string,
    loginUserId: string,
    dto: LeaveOpeningClosingRequestDTO,
  ): Promise<LeaveOpeningClosingResponse> {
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
    dto: LeaveOpeningClosingFiltersDTO,
  ): Promise<LeaveOpeningClosingRowDTO[]> {
    const userIds = await this.pageUserIds(companyId, loginUserId, dto);
    if (!userIds.length) return [];
    return this.buildRows(companyId, loginUserId, dto, userIds);
  }

  private async countEmployees(
    companyId: string,
    loginUserId: string,
    dto: LeaveOpeningClosingFiltersDTO,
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
    dto: LeaveOpeningClosingFiltersDTO,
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
    dto: LeaveOpeningClosingFiltersDTO,
    userIds: string[],
  ): Promise<LeaveOpeningClosingRowDTO[]> {
    const employeeRows = await this.baseBalanceQuery(companyId, loginUserId, dto)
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
      .getMany();

    const userById = new Map<string, EmployeeLeaveBalanceEntity>();
    for (const b of employeeRows as EmployeeLeaveBalanceEntity[]) {
      if (!userById.has(b.user_id)) userById.set(b.user_id, b);
    }

    const ledgers = (await this._dbService
      .createQueryBuilder('EmployeeLeaveLedgerEntity', 'll')
      .innerJoin('ll.leaveType', 'lpt')
      .leftJoinAndSelect('ll.leaveType', 'lplt')
      .leftJoinAndSelect('lplt.leaveType', 'clt')
      .where('ll.user_id IN (:...userIds)', { userIds })
      .andWhere('lpt.company_leave_plan_id = :planId', { planId: dto.company_leave_plan_id })
      .andWhere(dto.end_date ? 'll.transaction_date <= :endDate' : '1=1', {
        endDate: dto.end_date,
      })
      .orderBy('ll.user_id', 'ASC')
      .addOrderBy('ll.leave_plan_leave_type_id', 'ASC')
      .addOrderBy('ll.transaction_date', 'ASC')
      .getMany()) as EmployeeLeaveLedgerEntity[];

    const byUser = new Map<string, EmployeeLeaveLedgerEntity[]>();
    for (const l of ledgers) {
      const list = byUser.get(l.user_id) ?? [];
      list.push(l);
      byUser.set(l.user_id, list);
    }

    return userIds
      .map((uid) => {
        const emp = userById.get(uid);
        if (!emp) return null;
        return mapRow(emp, byUser.get(uid) ?? [], dto);
      })
      .filter((r): r is LeaveOpeningClosingRowDTO => r !== null);
  }

  private baseBalanceQuery(
    companyId: string,
    loginUserId: string,
    dto: LeaveOpeningClosingFiltersDTO,
  ): SelectQueryBuilder<EmployeeLeaveBalanceEntity> {
    const qb = this._dbService
      .createQueryBuilder('EmployeeLeaveBalanceEntity', 'elb')
      .innerJoin('elb.user', 'u')
      .innerJoin('u.jobDetail', 'jd')
      .leftJoin('u.user_info', 'ui')
      .innerJoin('elb.leavePlanLeaveType', 'lpt')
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

function mapRow(
  balance: EmployeeLeaveBalanceEntity,
  ledgers: EmployeeLeaveLedgerEntity[],
  dto: LeaveOpeningClosingFiltersDTO,
): LeaveOpeningClosingRowDTO {
  const user = balance.user;
  const jd = user?.jobDetail;
  const rm = jd?.reportingManager;

  const byType = new Map<number, EmployeeLeaveLedgerEntity[]>();
  for (const l of ledgers) {
    const key = l.leave_plan_leave_type_id;
    const list = byType.get(key) ?? [];
    list.push(l);
    byType.set(key, list);
  }

  const start = dto.start_date;
  const end = dto.end_date;

  const leave_types: LeaveOpeningClosingLeaveTypeDTO[] = [];
  let totalConsumed = 0;

  for (const [, items] of byType) {
    let opening = 0;
    let closing = 0;
    let accrued = 0;
    let credit = 0;
    let consumed = 0;
    let firstInRangeSeen = false;
    let seenPrior = false;

    for (const l of items) {
      const txDate = l.transaction_date
        ? new Date(l.transaction_date).toISOString().slice(0, 10)
        : '';
      const beforeStart = !!start && !!txDate && txDate < start;
      const afterEnd = !!end && !!txDate && txDate > end;
      if (afterEnd) continue;

      if (beforeStart) {
        opening = Number(l.balance_after ?? 0) || 0;
        seenPrior = true;
        continue;
      }

      if (!firstInRangeSeen) {
        if (!seenPrior) opening = Number(l.balance_before ?? 0) || 0;
        firstInRangeSeen = true;
      }

      const amount = Number(l.days ?? 0);
      if (Number.isFinite(amount)) {
        if (l.transaction_type === LeaveLedgerTransactionType.ACCRUED) accrued += amount;
        else if (l.transaction_type === LeaveLedgerTransactionType.CREDIT) credit += amount;
        else if (l.transaction_type === LeaveLedgerTransactionType.USED)
          consumed += Math.abs(amount);
      }

      closing = Number(l.balance_after ?? 0) || 0;
    }

    if (!firstInRangeSeen && seenPrior) closing = opening;
    if (!firstInRangeSeen && !seenPrior) continue;

    const lpt = items[0].leaveType;
    leave_types.push({
      name: lpt?.leaveType?.leave_type_name ?? '',
      opening_balance: opening.toFixed(2),
      accrued: accrued.toFixed(2),
      credit: credit.toFixed(2),
      consumed: consumed.toFixed(2),
      closing_balance: closing.toFixed(2),
      unit: lpt?.calculated_in ?? '',
    });
    totalConsumed += consumed;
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
    days_consumed: totalConsumed.toFixed(2),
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
