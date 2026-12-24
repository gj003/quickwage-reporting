import { Injectable } from '@nestjs/common';
import { DatabaseService } from 'src/database/database.service';
import { AttendanceRequestEntity } from 'src/database/entities/attendance-request.entity';
import { AttendancePolicyIpRestrictionEntity } from 'src/database/entities/attendance_policy_ip_restriction.entity';
import { AttendanceRequestStatus } from 'src/common/enum';
import type { SelectQueryBuilder } from 'typeorm';
import { applyHierarchyFilter } from '../../leave/filters/hierarchy.filter';
import {
  AttendanceExceptionFiltersDTO,
  AttendanceExceptionRequestDTO,
  AttendanceExceptionResponse,
  AttendanceExceptionRowDTO,
} from '../dto/attendance-exception.dto';

type Meta = Record<string, unknown> | null;

@Injectable()
export class AttendanceExceptionListService {
  constructor(private readonly _dbService: DatabaseService) {}

  async list(
    companyId: string,
    loginUserId: string,
    dto: AttendanceExceptionRequestDTO,
  ): Promise<AttendanceExceptionResponse> {
    const qb = this.buildBaseQuery(companyId, loginUserId, dto)
      .orderBy('ar.created_at', 'DESC')
      .skip(dto.skip)
      .take(dto.limit);

    const [rows, total] = (await qb.getManyAndCount()) as [AttendanceRequestEntity[], number];
    const ipMap = await this.loadIpRanges(companyId, rows);
    const list = rows.map((r) => mapRow(r, ipMap));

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
    dto: AttendanceExceptionFiltersDTO,
  ): Promise<AttendanceExceptionRowDTO[]> {
    const qb = this.buildBaseQuery(companyId, loginUserId, dto).orderBy('ar.created_at', 'DESC');
    const rows = (await qb.getMany()) as AttendanceRequestEntity[];
    const ipMap = await this.loadIpRanges(companyId, rows);
    return rows.map((r) => mapRow(r, ipMap));
  }

  private buildBaseQuery(
    companyId: string,
    loginUserId: string,
    dto: AttendanceExceptionFiltersDTO,
  ): SelectQueryBuilder<AttendanceRequestEntity> {
    const qb = this._dbService
      .createQueryBuilder('AttendanceRequestEntity', 'ar')
      .leftJoinAndSelect('ar.user', 'u')
      .leftJoinAndSelect('u.user_info', 'ui')
      .leftJoinAndSelect('u.jobDetail', 'jd')
      .leftJoinAndSelect('jd.department', 'dept')
      .leftJoinAndSelect('dept.costCenter', 'cc')
      .leftJoinAndSelect('jd.designation', 'desig')
      .leftJoinAndSelect('jd.work_location', 'loc')
      .leftJoinAndSelect('jd.reportingManager', 'rm')
      .leftJoinAndSelect('rm.user_info', 'rmi')
      .where('ar.company_id = :companyId', { companyId })
      .andWhere(`(ar.status IN (:...exceptionStatuses) OR (ar.meta ? 'error_message'))`, {
        exceptionStatuses: [AttendanceRequestStatus.REJECTED, AttendanceRequestStatus.CANCELLED],
      });

    if (dto.request_type) {
      qb.andWhere('ar.request_type = :requestType', { requestType: dto.request_type });
    }

    const departmentIds = dto.getDepartmentIds();
    if (departmentIds.length) {
      qb.andWhere('jd.department_id IN (:...departmentIds)', { departmentIds });
    }

    const locationIds = dto.getLocationIds();
    if (locationIds.length) {
      qb.andWhere('jd.work_location_id IN (:...locationIds)', { locationIds });
    }

    if (dto.search) {
      qb.andWhere(
        `(ui.first_name ILIKE :search OR ui.last_name ILIKE :search OR u.emp_id ILIKE :search OR u.email ILIKE :search)`,
        { search: `%${dto.search}%` },
      );
    }

    applyHierarchyFilter(qb, {
      jobDetailAlias: 'jd',
      hierarchy: dto.hierarchy,
      loginUserId,
    });

    return qb as SelectQueryBuilder<AttendanceRequestEntity>;
  }

  private async loadIpRanges(
    companyId: string,
    rows: AttendanceRequestEntity[],
  ): Promise<Map<string, string>> {
    const policyIds = Array.from(
      new Set(rows.map((r) => r.time_tracking_policy_id).filter(Boolean)),
    );
    if (!policyIds.length) return new Map();

    const ipRows = (await this._dbService
      .createQueryBuilder('AttendancePolicyIpRestrictionEntity', 'r')
      .where('r.org_id = :companyId', { companyId })
      .andWhere('r.attendance_policy_id IN (:...policyIds)', { policyIds })
      .andWhere(`r.status = 'active'`)
      .getMany()) as AttendancePolicyIpRestrictionEntity[];

    const byPolicy = new Map<string, string[]>();
    for (const r of ipRows) {
      const list = byPolicy.get(r.attendance_policy_id) ?? [];
      list.push(r.cidr_or_ip);
      byPolicy.set(r.attendance_policy_id, list);
    }
    const out = new Map<string, string>();
    for (const [k, v] of byPolicy) out.set(k, v.sort().join(', '));
    return out;
  }
}

function mapRow(
  ar: AttendanceRequestEntity,
  ipMap: Map<string, string>,
): AttendanceExceptionRowDTO {
  const info = ar.user?.user_info;
  const empName = fullName(info?.first_name, info?.last_name);
  const rm = ar.user?.jobDetail?.reportingManager;
  const rmName = fullName(rm?.user_info?.first_name, rm?.user_info?.last_name);
  const meta: Meta = ar.meta ?? null;
  const userIp = metaString(meta, 'user_ip') ?? '';
  const errorMessage = metaString(meta, 'error_message') ?? ar.comments ?? '';

  return {
    employee_name: empName,
    job_title: ar.user?.jobDetail?.designation?.name ?? '',
    location: locationLabel(ar.user?.jobDetail?.work_location),
    reporting_manager: rmName,
    sub_department: '',
    department: ar.user?.jobDetail?.department?.name ?? '',
    cost_center: ar.user?.jobDetail?.department?.costCenter?.name ?? '',
    request_type: ar.request_type ?? '',
    requested_on: ar.created_at ? new Date(ar.created_at).toISOString() : '',
    user_ip_address: userIp,
    ip_address_ranges: ipMap.get(ar.time_tracking_policy_id) ?? '',
    error_message: errorMessage,
  };
}

function fullName(first?: string | null, last?: string | null): string {
  return `${first ?? ''} ${last ?? ''}`.trim();
}

function metaString(meta: Meta, key: string): string | null {
  if (!meta) return null;
  const v = (meta as Record<string, unknown>)[key];
  return typeof v === 'string' && v.length ? v : null;
}

function locationLabel(loc?: { title?: string; city?: string } | null): string {
  if (!loc) return '';
  return loc.title || loc.city || '';
}
