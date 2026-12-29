import { Injectable } from '@nestjs/common';
import { DatabaseService } from 'src/database/database.service';
import { LeaveStatus } from 'src/common/enum';
import { LeaveApplicationEntity } from 'src/database/entities/leave-application.entity';
import {
  LeaveReportFiltersDTO,
  LeaveReportRequestDTO,
  LeaveReportResponse,
  LeaveReportRowDTO,
} from '../dto/leave-report.dto';
import type { SelectQueryBuilder } from 'typeorm';
import { applyHierarchyFilter } from '../filters/hierarchy.filter';
import { getSkip, parseIdCsv } from '../dto/filter-helpers';

@Injectable()
export class RejectedLeaveListService {
  constructor(private readonly _dbService: DatabaseService) {}

  async list(
    companyId: string,
    loginUserId: string,
    dto: LeaveReportRequestDTO,
  ): Promise<LeaveReportResponse> {
    const qb = this.buildBaseQuery(companyId, loginUserId, dto)
      .orderBy('la.created_at', 'DESC')
      .skip(getSkip(dto))
      .take(dto.limit);

    const [rows, total] = (await qb.getManyAndCount()) as [LeaveApplicationEntity[], number];
    const list = rows.map(mapRow);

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
    dto: LeaveReportFiltersDTO,
  ): Promise<LeaveReportRowDTO[]> {
    const qb = this.buildBaseQuery(companyId, loginUserId, dto).orderBy('la.created_at', 'DESC');
    const rows = (await qb.getMany()) as LeaveApplicationEntity[];
    return rows.map(mapRow);
  }

  private buildBaseQuery(
    companyId: string,
    loginUserId: string,
    dto: LeaveReportFiltersDTO,
  ): SelectQueryBuilder<LeaveApplicationEntity> {
    const qb = this._dbService
      .createQueryBuilder('LeaveApplicationEntity', 'la')
      .leftJoinAndSelect('la.user', 'u')
      .leftJoinAndSelect('u.user_info', 'ui')
      .leftJoinAndSelect('u.jobDetail', 'jd')
      .leftJoinAndSelect('jd.department', 'dept')
      .leftJoinAndSelect('jd.designation', 'desig')
      .leftJoinAndSelect('jd.work_location', 'loc')
      .leftJoinAndSelect('jd.reportingManager', 'rm')
      .leftJoinAndSelect('rm.user_info', 'rmi')
      .leftJoinAndSelect('la.leave_type', 'lplt')
      .leftJoinAndSelect('lplt.leaveType', 'clt')
      .leftJoinAndSelect('la.approvals', 'appr', 'appr.approval_status = :apprRejected', {
        apprRejected: LeaveStatus.REJECTED,
      })
      .leftJoinAndSelect('appr.approver', 'apprUser')
      .leftJoinAndSelect('apprUser.user_info', 'apprUi')
      .where('la.status = :rejected', { rejected: LeaveStatus.REJECTED })
      .andWhere('u.company_id = :companyId', { companyId });

    const departmentIds = parseIdCsv(dto.departmentIds);
    if (departmentIds.length) {
      qb.andWhere('jd.department_id IN (:...departmentIds)', { departmentIds });
    }

    const locationIds = parseIdCsv(dto.locationIds);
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

    return qb as SelectQueryBuilder<LeaveApplicationEntity>;
  }
}

function mapRow(la: LeaveApplicationEntity): LeaveReportRowDTO {
  const empName = fullName(la.user?.user_info?.first_name, la.user?.user_info?.last_name);
  const rm = la.user?.jobDetail?.reportingManager;
  const rmName = fullName(rm?.user_info?.first_name, rm?.user_info?.last_name);
  const latestRejected = (la.approvals ?? [])
    .filter((a) => a.approval_status === LeaveStatus.REJECTED)
    .sort((a, b) => +new Date(b.created_at) - +new Date(a.created_at))[0];
  const approver = latestRejected?.approver;
  const rejectedByName = fullName(approver?.user_info?.first_name, approver?.user_info?.last_name);

  return {
    employee_name: empName,
    rejected_by: rejectedByName,
    job_title: la.user?.jobDetail?.designation?.name ?? '',
    department: la.user?.jobDetail?.department?.name ?? '',
    sub_department: '',
    location: locationLabel(la.user?.jobDetail?.work_location),
    reporting_manager: rmName,
    leave_type: la.leave_type?.leaveType?.leave_type_name ?? '',
    request_date: la.created_at ? new Date(la.created_at).toISOString().slice(0, 10) : '',
    error_message: latestRejected?.remark ?? '',
  };
}

function fullName(first?: string | null, last?: string | null): string {
  return `${first ?? ''} ${last ?? ''}`.trim();
}

function locationLabel(loc?: { title?: string; city?: string } | null): string {
  if (!loc) return '';
  return loc.title || loc.city || '';
}
