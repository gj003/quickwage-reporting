import { Injectable } from '@nestjs/common';
import { DatabaseService } from 'src/database/database.service';
import {
  LeaveReportFilterOptionDTO,
  LeaveReportFilterSearchDTO,
} from '../../dto/leave-report-filter.dto';

@Injectable()
export class LeavePlanFilterService {
  constructor(private readonly _dbService: DatabaseService) {}

  async search(
    companyId: string,
    dto: LeaveReportFilterSearchDTO,
  ): Promise<LeaveReportFilterOptionDTO[]> {
    const qb = this._dbService
      .createQueryBuilder('CompanyLeavePlanEntity', 'clp')
      .select(['clp.company_leave_plan_id AS id', 'clp.plan_name AS name'])
      .where('clp.company_id = :companyId', { companyId })
      .andWhere('clp.is_active = :active', { active: true });

    if (dto.search?.trim()) {
      qb.andWhere('clp.plan_name ILIKE :search', { search: `%${dto.search.trim()}%` });
    }

    const rows = await qb
      .orderBy('LOWER(clp.plan_name)', 'ASC')
      .limit(dto.limit ?? 25)
      .getRawMany<{ id: number; name: string }>();

    return rows.map((r) => ({ id: Number(r.id), name: r.name }));
  }
}
