import { Injectable } from '@nestjs/common';
import { DatabaseService } from 'src/database/database.service';
import {
  LeaveReportFilterOptionDTO,
  LeaveReportFilterSearchDTO,
} from '../../dto/leave-report-filter.dto';

@Injectable()
export class BusinessUnitFilterService {
  constructor(private readonly _dbService: DatabaseService) {}

  async search(
    companyId: string,
    dto: LeaveReportFilterSearchDTO,
  ): Promise<LeaveReportFilterOptionDTO[]> {
    const qb = this._dbService
      .createQueryBuilder('BusinessUnitEntity', 'bu')
      .select(['bu.id AS id', 'bu.name AS name'])
      .where('bu.company_id = :companyId', { companyId })
      .andWhere('(bu.status IS NULL OR bu.status = :status)', { status: true });

    if (dto.search?.trim()) {
      qb.andWhere('bu.name ILIKE :search', { search: `%${dto.search.trim()}%` });
    }

    const rows = await qb
      .orderBy('LOWER(bu.name)', 'ASC')
      .limit(dto.limit ?? 25)
      .getRawMany<{ id: number; name: string | null }>();

    return rows.filter((r) => r.name).map((r) => ({ id: Number(r.id), name: r.name as string }));
  }
}
