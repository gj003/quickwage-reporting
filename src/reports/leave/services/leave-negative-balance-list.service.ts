import { Injectable } from '@nestjs/common';
import type { SelectQueryBuilder } from 'typeorm';

import { LeaveLedgerTransactionType } from 'src/common/enum';
import { DatabaseService } from 'src/database/database.service';
import { EmployeeLeaveBalanceEntity } from 'src/database/entities/employee-leave-balance.entity';
import { EmployeeLeaveLedgerEntity } from 'src/database/entities/employee-leave-ledger.entity';

import {
  LeaveNegativeBalanceFiltersDTO,
  LeaveNegativeBalanceLeaveTypeDTO,
  LeaveNegativeBalanceRequestDTO,
  LeaveNegativeBalanceResponse,
  LeaveNegativeBalanceRowDTO,
} from '../dto/leave-negative-balance.dto';
import { applyHierarchyFilter } from '../filters/hierarchy.filter';
import { getBusinessUnitIds, getDepartmentIds, getLocationIds, getSkip } from '../dto/filter-helpers';

@Injectable()
export class LeaveNegativeBalanceListService {
  constructor(private readonly _dbService: DatabaseService) {}

  async list(
    companyId: string,
    loginUserId: string,
    dto: LeaveNegativeBalanceRequestDTO,
  ): Promise<LeaveNegativeBalanceResponse> {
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
    dto: LeaveNegativeBalanceFiltersDTO,
  ): Promise<LeaveNegativeBalanceRowDTO[]> {
    const userIds = await this.pageUserIds(companyId, loginUserId, dto);
    if (!userIds.length) return [];
    return this.buildRows(companyId, loginUserId, dto, userIds);
  }

  private async countEmployees(
    companyId: string,
    loginUserId: string,
    dto: LeaveNegativeBalanceFiltersDTO,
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
    dto: LeaveNegativeBalanceFiltersDTO,
    skip?: number,
    take?: number,
  ): Promise<string[]> {
    const qb = this.baseBalanceQuery(companyId, loginUserId, dto)
      .select('elb.user_id', 'user_id')
      .addSelect('MIN(elb.available_days)', 'lowest')
      .groupBy('elb.user_id')
      .orderBy('lowest', 'ASC');

    if (typeof skip === 'number') qb.offset(skip);
    if (typeof take === 'number') qb.limit(take);

    const rows = await qb.getRawMany<{ user_id: string }>();
    return rows.map((r) => r.user_id);
  }

  private async buildRows(
    companyId: string,
    loginUserId: string,
    dto: LeaveNegativeBalanceFiltersDTO,
    userIds: string[],
  ): Promise<LeaveNegativeBalanceRowDTO[]> {
    const balances = (await this.baseBalanceQuery(companyId, loginUserId, dto)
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
      .orderBy('elb.user_id', 'ASC')
      .getMany()) as EmployeeLeaveBalanceEntity[];

    const negativeByUser = new Map<string, EmployeeLeaveBalanceEntity[]>();
    for (const b of balances) {
      if (Number(b.available_days) >= 0) continue;
      const list = negativeByUser.get(b.user_id) ?? [];
      list.push(b);
      negativeByUser.set(b.user_id, list);
    }

    const ledgerQb = this._dbService
      .createQueryBuilder('EmployeeLeaveLedgerEntity', 'll')
      .innerJoin('ll.leaveType', 'lpt')
      .where('ll.user_id IN (:...userIds)', { userIds })
      .andWhere('lpt.company_leave_plan_id = :planId', { planId: dto.company_leave_plan_id })
      .andWhere('ll.transaction_type IN (:...txTypes)', {
        txTypes: [LeaveLedgerTransactionType.ACCRUED, LeaveLedgerTransactionType.USED],
      });

    if (dto.start_date) {
      ledgerQb.andWhere('ll.transaction_date >= :startDate', { startDate: dto.start_date });
    }
    if (dto.end_date) {
      ledgerQb.andWhere('ll.transaction_date <= :endDate', { endDate: dto.end_date });
    }

    const ledgers = (await ledgerQb.getMany()) as EmployeeLeaveLedgerEntity[];

    type Totals = { accrued: number; consumed: number };
    const totalsByUserType = new Map<string, Map<number, Totals>>();
    for (const l of ledgers) {
      const userMap = totalsByUserType.get(l.user_id) ?? new Map<number, Totals>();
      const t = userMap.get(l.leave_plan_leave_type_id) ?? { accrued: 0, consumed: 0 };
      const amount = Number(l.days ?? 0);
      if (Number.isFinite(amount)) {
        if (l.transaction_type === LeaveLedgerTransactionType.ACCRUED) t.accrued += amount;
        else if (l.transaction_type === LeaveLedgerTransactionType.USED)
          t.consumed += Math.abs(amount);
      }
      userMap.set(l.leave_plan_leave_type_id, t);
      totalsByUserType.set(l.user_id, userMap);
    }

    return userIds
      .map((uid) => negativeByUser.get(uid))
      .filter((v): v is EmployeeLeaveBalanceEntity[] => Array.isArray(v) && v.length > 0)
      .map((userBalances) =>
        mapRow(userBalances, totalsByUserType.get(userBalances[0].user_id) ?? new Map()),
      );
  }

  private baseBalanceQuery(
    companyId: string,
    loginUserId: string,
    dto: LeaveNegativeBalanceFiltersDTO,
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
      })
      .andWhere(
        'EXISTS (SELECT 1 FROM employee_leave_balances elb2 ' +
          'INNER JOIN leave_plan_leave_types lpt2 ON lpt2.leave_plan_leave_type_id = elb2.leave_plan_leave_type_id ' +
          'WHERE elb2.user_id = elb.user_id AND elb2.deleted_at IS NULL ' +
          'AND lpt2.company_leave_plan_id = :planId AND elb2.available_days < 0)',
      );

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
  balances: EmployeeLeaveBalanceEntity[],
  totalsByType: Map<number, { accrued: number; consumed: number }>,
): LeaveNegativeBalanceRowDTO {
  const first = balances[0];
  const user = first.user;
  const jd = user?.jobDetail;
  const rm = jd?.reportingManager;

  let totalConsumed = 0;
  const leave_types: LeaveNegativeBalanceLeaveTypeDTO[] = balances.map((b) => {
    const lpt = b.leavePlanLeaveType;
    const totals = totalsByType.get(b.leave_plan_leave_type_id) ?? { accrued: 0, consumed: 0 };
    totalConsumed += totals.consumed;
    return {
      name: lpt?.leaveType?.leave_type_name ?? '',
      accrued: totals.accrued.toFixed(2),
      balance: b.available_days,
      consumed: totals.consumed.toFixed(2),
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
