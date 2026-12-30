import { ConflictException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { ILike, Not, type FindOptionsWhere } from 'typeorm';
import { DatabaseService } from 'src/database/database.service';
import type { ReportSavedViewEntity } from 'src/database/entities/report-saved-view.entity';
import type { ReportProvider, ReportRequester } from './dto/report-platform.dto';
import type {
  CreateReportSavedViewDTO,
  ReportSavedViewDTO,
  ReportSavedViewListRequestDTO,
  UpdateReportSavedViewDTO,
} from './dto/report-saved-view.dto';
import { findReport } from './report-provider.registry';

const COLLECTION = 'ReportSavedViewEntity';
const escapeLike = (value: string) => value.replace(/[\\%_]/g, (ch) => `\\${ch}`);

/**
 * Per-user saved report views for any report module: "Save As New", "Save",
 * "Rename" and the default view.
 */
@Injectable()
export class ReportSavedViewService {
  private readonly logger = new Logger(ReportSavedViewService.name);

  constructor(private readonly db: DatabaseService) {}

  async list(
    provider: ReportProvider,
    requester: ReportRequester,
    dto: ReportSavedViewListRequestDTO,
  ) {
    const base: FindOptionsWhere<ReportSavedViewEntity> = {
      ...this.ownerWhere(provider, requester),
      ...(dto.report_type ? { report_type: dto.report_type } : {}),
    };
    const search = dto.search?.trim();
    const where = search ? { ...base, name: ILike(`%${escapeLike(search)}%`) } : base;
    const [views, total] = await Promise.all([
      this.db.find<ReportSavedViewEntity>(COLLECTION, {
        where,
        // Default view first, then alphabetical, as in the view dropdown.
        order: { is_default: 'DESC', name: 'ASC' },
        skip: (dto.page - 1) * dto.limit,
        take: dto.limit,
      }),
      this.db.count<ReportSavedViewEntity>(COLLECTION, { where }),
    ]);
    return {
      list: views.map(toDTO),
      total,
      page: dto.page,
      limit: dto.limit,
      pages: Math.max(1, Math.ceil(total / dto.limit)),
    };
  }

  async get(
    provider: ReportProvider,
    requester: ReportRequester,
    id: string,
  ): Promise<ReportSavedViewDTO> {
    return toDTO(await this.findOwned(provider, requester, id));
  }

  /** The entity, for schedules created from a view. */
  async findOwned(
    provider: ReportProvider,
    requester: ReportRequester,
    id: string,
  ): Promise<ReportSavedViewEntity> {
    const view = await this.db.findOne<ReportSavedViewEntity>(COLLECTION, {
      where: { report_saved_view_id: id, ...this.ownerWhere(provider, requester) },
    });
    if (!view) throw new NotFoundException('Report view not found.');
    return view;
  }

  async create(
    provider: ReportProvider,
    requester: ReportRequester,
    dto: CreateReportSavedViewDTO,
  ): Promise<ReportSavedViewDTO> {
    await findReport(provider, dto.report_type, requester);
    const selection = await provider.validateSelection(
      dto.report_type,
      dto.filters ?? {},
      dto.columns,
      requester,
    );
    const name = dto.name.trim();
    await this.assertNameFree(provider, requester, dto.report_type, name);

    const view = await this.db.runInTransaction(async (trx) => {
      if (dto.is_default) await this.clearDefault(trx, provider, requester, dto.report_type);
      return trx.create<ReportSavedViewEntity>(COLLECTION, {
        company_id: requester.company_id,
        user_id: requester.user_id,
        module: provider.module,
        report_type: dto.report_type,
        name,
        filters: selection.filters,
        columns: selection.columns,
        show_column_filters: dto.show_column_filters ?? false,
        is_default: dto.is_default ?? false,
      });
    });
    this.log('report_view.created', view);
    return toDTO(view);
  }

  async update(
    provider: ReportProvider,
    requester: ReportRequester,
    id: string,
    dto: UpdateReportSavedViewDTO,
  ): Promise<ReportSavedViewDTO> {
    const view = await this.findOwned(provider, requester, id);
    const patch: Partial<ReportSavedViewEntity> = {};

    if (dto.name !== undefined) {
      patch.name = dto.name.trim();
      await this.assertNameFree(provider, requester, view.report_type, patch.name, id);
    }
    if (dto.filters !== undefined || dto.columns !== undefined) {
      const selection = await provider.validateSelection(
        view.report_type,
        dto.filters ?? view.filters,
        dto.columns ?? view.columns,
        requester,
      );
      if (dto.filters !== undefined) patch.filters = selection.filters;
      if (dto.columns !== undefined) patch.columns = selection.columns;
    }
    if (dto.show_column_filters !== undefined) patch.show_column_filters = dto.show_column_filters;
    if (dto.is_default !== undefined) patch.is_default = dto.is_default;

    const updated = await this.db.runInTransaction(async (trx) => {
      if (dto.is_default) await this.clearDefault(trx, provider, requester, view.report_type, id);
      return trx.updateOne<ReportSavedViewEntity>(
        COLLECTION,
        { where: { report_saved_view_id: id, company_id: requester.company_id } },
        patch,
      );
    });
    this.log('report_view.updated', updated ?? view, { fields: Object.keys(patch) });
    return toDTO(updated ?? view);
  }

  async remove(provider: ReportProvider, requester: ReportRequester, id: string) {
    const view = await this.findOwned(provider, requester, id);
    await this.db.softDelete<ReportSavedViewEntity>(COLLECTION, {
      report_saved_view_id: id,
      ...this.ownerWhere(provider, requester),
    });
    this.log('report_view.deleted', view);
    return { report_saved_view_id: id, deleted: true };
  }

  private ownerWhere(provider: ReportProvider, requester: ReportRequester) {
    return {
      company_id: requester.company_id,
      user_id: requester.user_id,
      module: provider.module,
    };
  }

  private async assertNameFree(
    provider: ReportProvider,
    requester: ReportRequester,
    reportType: string,
    name: string,
    exceptId?: string,
  ) {
    const clash = await this.db.findOne<ReportSavedViewEntity>(COLLECTION, {
      where: {
        ...this.ownerWhere(provider, requester),
        report_type: reportType,
        name: ILike(escapeLike(name)),
        ...(exceptId ? { report_saved_view_id: Not(exceptId) } : {}),
      },
    });
    if (clash)
      throw new ConflictException(`A view named "${name}" already exists for this report.`);
  }

  private async clearDefault(
    trx: DatabaseService,
    provider: ReportProvider,
    requester: ReportRequester,
    reportType: string,
    exceptId?: string,
  ) {
    await trx.update<ReportSavedViewEntity>(
      COLLECTION,
      {
        where: {
          ...this.ownerWhere(provider, requester),
          report_type: reportType,
          is_default: true,
          ...(exceptId ? { report_saved_view_id: Not(exceptId) } : {}),
        },
      },
      { is_default: false },
    );
  }

  private log(event: string, view: ReportSavedViewEntity, extra: Record<string, unknown> = {}) {
    this.logger.log(
      {
        event,
        report_saved_view_id: view.report_saved_view_id,
        module: view.module,
        report_type: view.report_type,
        company_id: view.company_id,
        user_id: view.user_id,
        ...extra,
      },
      'Report view changed',
    );
  }
}

function toDTO(view: ReportSavedViewEntity): ReportSavedViewDTO {
  return {
    report_saved_view_id: view.report_saved_view_id,
    report_saved_view_code: view.report_saved_view_code,
    report_type: view.report_type,
    name: view.name,
    filters: view.filters ?? {},
    columns: view.columns ?? [],
    show_column_filters: view.show_column_filters ?? false,
    is_default: view.is_default ?? false,
    created_at: view.created_at,
    updated_at: view.updated_at,
  };
}
