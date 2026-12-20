import { Injectable } from '@nestjs/common';
import { DatabaseService } from 'src/database/database.service';
import {
  LeaveReportFilterOptionDTO,
  LeaveReportFilterSearchDTO,
} from '../../dto/leave-report-filter.dto';

@Injectable()
export class LocationFilterService {
  constructor(private readonly _dbService: DatabaseService) {}

  async search(
    companyId: string,
    dto: LeaveReportFilterSearchDTO,
  ): Promise<LeaveReportFilterOptionDTO[]> {
    const qb = this._dbService
      .createQueryBuilder('HRMS_AddressEntity', 'addr')
      .select(['addr.id AS id', 'addr.title AS name'])
      .where('addr.company_id = :companyId', { companyId })
      .andWhere('addr.status = :status', { status: true });

    if (dto.search?.trim()) {
      const term = `%${dto.search.trim()}%`;
      qb.andWhere('(addr.title ILIKE :term OR addr.city ILIKE :term)', { term });
    }

    const rows = await qb
      .orderBy('LOWER(addr.title)', 'ASC')
      .limit(dto.limit ?? 25)
      .getRawMany<{ id: number; name: string | null }>();

    return rows.filter((r) => r.name).map((r) => ({ id: Number(r.id), name: r.name as string }));
  }
}
