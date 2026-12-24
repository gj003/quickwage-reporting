import { Injectable } from '@nestjs/common';
import { DatabaseService } from 'src/database/database.service';
import {
  LeaveReportFilterOptionDTO,
  LeaveReportFilterSearchDTO,
} from '../../dto/leave-report-filter.dto';

@Injectable()
export class LeaveTypeFilterService {
  constructor(private readonly _dbService: DatabaseService) {}

  async search(
    companyId: string,
    dto: LeaveReportFilterSearchDTO,
  ): Promise<LeaveReportFilterOptionDTO[]> {
    const qb = this._dbService
      .createQueryBuilder('CompanyLeaveTypeEntity', 'clt')
      .select(['clt.leave_type_id AS id', 'clt.leave_type_name AS name'])
      .where('clt.company_id = :companyId', { companyId })
      .andWhere('clt.is_active = :active', { active: true });

    if (dto.search?.trim()) {
      qb.andWhere('clt.leave_type_name ILIKE :search', { search: `%${dto.search.trim()}%` });
    }

    const rows = await qb
      .orderBy('LOWER(clt.leave_type_name)', 'ASC')
      .limit(dto.limit ?? 25)
      .getRawMany<{ id: number; name: string }>();

    return rows.map((r) => ({ id: Number(r.id), name: r.name }));
  }
}
