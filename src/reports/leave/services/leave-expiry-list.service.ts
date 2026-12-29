import { Injectable } from '@nestjs/common';
import type { SelectQueryBuilder } from 'typeorm';

import { LeaveLedgerTransactionType } from 'src/common/enum';
import { DatabaseService } from 'src/database/database.service';
import { EmployeeLeaveLedgerEntity } from 'src/database/entities/employee-leave-ledger.entity';

import {
  LeaveExpiryFiltersDTO,
  LeaveExpiryLeaveTypeDTO,
  LeaveExpiryRequestDTO,
  LeaveExpiryResponse,
  LeaveExpiryRowDTO,
} from '../dto/leave-expiry.dto';
import { applyHierarchyFilter } from '../filters/hierarchy.filter';
import { getBusinessUnitIds, getDepartmentIds, getLocationIds, getSkip } from '../dto/filter-helpers';

const EXPIRING_TX_TYPES = [
  LeaveLedgerTransactionType.CARRY_FORWARD,
  LeaveLedgerTransactionType.CREDIT,
];

@Injectable()
export class LeaveExpiryListService {
  constructor(private readonly _dbService: DatabaseService) {}

  async list(
    companyId: string,
    loginUserId: string,
    dto: LeaveExpiryRequestDTO,
  ): Promise<LeaveExpiryResponse> {
    const rows = await this.buildAll(companyId, loginUserId, dto);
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
    dto: LeaveExpiryFiltersDTO,
  ): Promise<LeaveExpiryRowDTO[]> {
    return this.buildAll(companyId, loginUserId, dto);
  }

  private async buildAll(
    companyId: string,
    loginUserId: string,
    dto: LeaveExpiryFiltersDTO,
  ): Promise<LeaveExpiryRowDTO[]> {
    const qb = this.baseLedgerQuery(companyId, loginUserId, dto)
      .leftJoinAndSelect('ll.leaveType', 'lplt')
      .leftJoinAndSelect('lplt.leaveType', 'clt')
      .leftJoinAndSelect('lplt.compOffAccrual', 'coa')
      .leftJoinAndSelect('ll.user', 'ul')
      .leftJoinAndSelect('ul.user_info', 'uli')
      .leftJoinAndSelect('ul.jobDetail', 'jdl')
      .leftJoinAndSelect('jdl.business_unit', 'bu')
      .leftJoinAndSelect('jdl.department', 'dept')
      .leftJoinAndSelect('jdl.designation', 'desig')
      .leftJoinAndSelect('jdl.work_location', 'loc')
      .leftJoinAndSelect('jdl.reportingManager', 'rm')
      .leftJoinAndSelect('rm.user_info', 'rmi')
      .orderBy('ll.transaction_date', 'DESC');

    const ledgers = (await qb.getMany()) as EmployeeLeaveLedgerEntity[];

    const byUser = new Map<string, EmployeeLeaveLedgerEntity[]>();
    const orderedUserIds: string[] = [];
    for (const l of ledgers) {
      if (!byUser.has(l.user_id)) {
        byUser.set(l.user_id, []);
        orderedUserIds.push(l.user_id);
      }
      byUser.get(l.user_id)!.push(l);
    }

    const rows: LeaveExpiryRowDTO[] = [];
    for (const uid of orderedUserIds) {
      const items = byUser.get(uid)!;
      const leaveTypes = items.map(toLeaveType).filter((lt): lt is LeaveExpiryLeaveTypeDTO => {
        if (!lt.validate_till) return false;
        if (dto.from_date && lt.validate_till < dto.from_date) return false;
        if (dto.to_date && lt.validate_till > dto.to_date) return false;
        return true;
      });
      if (!leaveTypes.length) continue;
      rows.push(buildRow(items[0], leaveTypes));
    }
    return rows;
  }

  private baseLedgerQuery(
    companyId: string,
    loginUserId: string,
    dto: LeaveExpiryFiltersDTO,
  ): SelectQueryBuilder<EmployeeLeaveLedgerEntity> {
    const qb = this._dbService
      .createQueryBuilder('EmployeeLeaveLedgerEntity', 'll')
      .innerJoin('ll.user', 'u')
      .innerJoin('u.jobDetail', 'jd')
      .leftJoin('u.user_info', 'ui')
      .innerJoin('ll.leaveType', 'lpt')
      .where('ll.transaction_type IN (:...txTypes)', { txTypes: EXPIRING_TX_TYPES })
      .andWhere('u.company_id = :companyId', { companyId })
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

    return qb as SelectQueryBuilder<EmployeeLeaveLedgerEntity>;
  }
}

function toLeaveType(l: EmployeeLeaveLedgerEntity): LeaveExpiryLeaveTypeDTO {
  const txDate = l.transaction_date ? new Date(l.transaction_date) : null;
  const lpt = l.leaveType;
  const expiresAfter = resolveExpiresAfterDays(l);
  const validityDate =
    txDate && expiresAfter > 0 ? new Date(txDate.getTime() + expiresAfter * 86_400_000) : null;

  return {
    name: lpt?.leaveType?.leave_type_name ?? '',
    assign_date: txDate ? txDate.toISOString().slice(0, 10) : '',
    unit: l.days,
    validate_till: validityDate ? validityDate.toISOString().slice(0, 10) : '',
  };
}

function resolveExpiresAfterDays(l: EmployeeLeaveLedgerEntity): number {
  const lpt = l.leaveType;
  if (!lpt) return 0;
  if (l.transaction_type === LeaveLedgerTransactionType.CARRY_FORWARD) {
    return lpt.expire_carried_forward_leaves
      ? Number(lpt.expire_carried_forward_leaves_expire_after ?? 0)
      : 0;
  }
  if (l.transaction_type === LeaveLedgerTransactionType.CREDIT) {
    const coa = lpt.compOffAccrual;
    return coa ? Number(coa.leave_expires_after_days ?? 0) : 0;
  }
  return 0;
}

function buildRow(
  first: EmployeeLeaveLedgerEntity,
  leaveTypes: LeaveExpiryLeaveTypeDTO[],
): LeaveExpiryRowDTO {
  const user = first.user;
  const jd = user?.jobDetail;
  const rm = jd?.reportingManager;

  return {
    employee_number: user?.emp_id ?? '',
    employee_name: fullName(user?.user_info?.first_name, user?.user_info?.last_name),
    job_title: jd?.designation?.name ?? '',
    business_unit: (jd?.business_unit as { name?: string } | undefined)?.name ?? '',
    department: jd?.department?.name ?? '',
    sub_department: '',
    location: locationLabel(jd?.work_location),
    reporting_manager: fullName(rm?.user_info?.first_name, rm?.user_info?.last_name),
    cost_center: jd?.cost_center ?? '',
    leave_types: leaveTypes,
  };
}

function fullName(first?: string | null, last?: string | null): string {
  return `${first ?? ''} ${last ?? ''}`.trim();
}

function locationLabel(loc?: { title?: string; city?: string } | null): string {
  if (!loc) return '';
  return loc.title || loc.city || '';
}
