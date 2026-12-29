import { Injectable, Logger } from '@nestjs/common';
import { ILike, type FindOptionsWhere } from 'typeorm';
import { DatabaseService } from 'src/database/database.service';
import type { EmployeeReportShortcutEntity } from 'src/database/entities/employee-report-shortcut.entity';
import type { ReportRequester } from '../../platform/dto/report-platform.dto';
import { customReportId } from '../custom/employee-custom-report-export.service.js';
import { EmployeeCustomReportService } from '../custom/employee-custom-report.service.js';
import type {
  EmployeeReportShortcutDTO,
  EmployeeReportShortcutListRequestDTO,
  EmployeeReportShortcutPage,
} from './dto/employee-report-shortcut.dto.js';

const COLLECTION = 'EmployeeReportShortcutEntity';
const escapeLike = (value: string) => value.replace(/[\\%_]/g, (ch) => `\\${ch}`);

/** Each user's favourite and recently used employee reports. */
@Injectable()
export class EmployeeReportShortcutService {
  private readonly logger = new Logger(EmployeeReportShortcutService.name);

  constructor(
    private readonly db: DatabaseService,
    private readonly customReports: EmployeeCustomReportService,
  ) {}

  /** Most recently used first, then the ones never used. */
  async list(
    requester: ReportRequester,
    dto: EmployeeReportShortcutListRequestDTO,
  ): Promise<EmployeeReportShortcutPage> {
    const { page, limit } = dto;
    const search = dto.search?.trim();
    const where: FindOptionsWhere<EmployeeReportShortcutEntity> = {
      company_id: requester.company_id,
      user_id: requester.user_id,
      ...(dto.is_favourite === undefined ? {} : { is_favourite: dto.is_favourite }),
      ...(search ? { report_key: ILike(`%${escapeLike(search)}%`) } : {}),
    };
    const [shortcuts, total] = await Promise.all([
      this.db.find<EmployeeReportShortcutEntity>(COLLECTION, {
        where,
        order: { last_used_at: { direction: 'DESC', nulls: 'LAST' }, report_key: 'ASC' },
        skip: (page - 1) * limit,
        take: limit,
      }),
      this.db.count<EmployeeReportShortcutEntity>(COLLECTION, { where }),
    ]);
    return {
      list: shortcuts.map(toDTO),
      total,
      page,
      limit,
      pages: Math.max(1, Math.ceil(total / limit)),
    };
  }

  async setFavourite(
    requester: ReportRequester,
    reportKey: string,
    is_favourite: boolean,
  ): Promise<EmployeeReportShortcutDTO> {
    const shortcut = await this.save(requester, reportKey, { is_favourite });
    this.logger.log(
      {
        event: 'employee_report_shortcut.favourite_set',
        report_key: reportKey,
        is_favourite,
        company_id: requester.company_id,
        user_id: requester.user_id,
      },
      'Employee report favourite changed',
    );
    return shortcut;
  }

  /** Records that the user ran the report just now. */
  markUsed(requester: ReportRequester, reportKey: string): Promise<EmployeeReportShortcutDTO> {
    return this.save(requester, reportKey, { last_used_at: new Date() });
  }

  private async save(
    requester: ReportRequester,
    report_key: string,
    changes: Partial<Pick<EmployeeReportShortcutEntity, 'is_favourite' | 'last_used_at'>>,
  ): Promise<EmployeeReportShortcutDTO> {
    // Taking out a favourite also works once the report is gone.
    const customId = changes.is_favourite === false ? undefined : customReportId(report_key);
    if (customId) await this.customReports.findVisible(requester, customId);

    const { company_id, user_id } = requester;
    const key = { company_id, user_id, report_key };
    const shortcut = await this.db.runInTransaction(async (trx) => {
      // Two first clicks at once would otherwise both insert.
      await trx.acquireTransactionLock(`employee_report_shortcut:${user_id}:${report_key}`);
      return (
        (await trx.updateOne<EmployeeReportShortcutEntity>(COLLECTION, { where: key }, changes)) ??
        (await trx.create<EmployeeReportShortcutEntity>(COLLECTION, {
          ...key,
          is_favourite: false,
          ...changes,
        }))
      );
    });
    return toDTO(shortcut);
  }
}

const toDTO = (shortcut: EmployeeReportShortcutEntity): EmployeeReportShortcutDTO => ({
  report_key: shortcut.report_key,
  is_favourite: shortcut.is_favourite ?? false,
  last_used_at: shortcut.last_used_at ?? null,
});
