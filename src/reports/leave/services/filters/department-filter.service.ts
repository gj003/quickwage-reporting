import { Injectable } from '@nestjs/common';
import { DatabaseService } from 'src/database/database.service';
import {
  LeaveReportFilterOptionDTO,
  LeaveReportFilterSearchDTO,
} from '../../dto/leave-report-filter.dto';

@Injectable()
export class DepartmentFilterService {
  constructor(private readonly _dbService: DatabaseService) {}

  async search(
    companyId: string,
    dto: LeaveReportFilterSearchDTO,
  ): Promise<LeaveReportFilterOptionDTO[]> {
    const qb = this._dbService
      .createQueryBuilder('DepartmentEntity', 'd')
      .select(['d.id AS id', 'd.name AS name'])
      .where('d.company_id = :companyId', { companyId })
      .andWhere('d.status = :status', { status: true });

    if (dto.search?.trim()) {
      qb.andWhere('d.name ILIKE :search', { search: `%${dto.search.trim()}%` });
    }

    const rows = await qb
      .orderBy('LOWER(d.name)', 'ASC')
      .limit(dto.limit ?? 25)
      .getRawMany<{ id: number; name: string }>();

    return rows.map((r) => ({ id: Number(r.id), name: r.name }));
  }
}
