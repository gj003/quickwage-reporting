import { BadRequestException, Injectable, Logger, type OnModuleInit } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import type { DataSource } from 'typeorm';
import { openRawQueryCursor } from '../raw-query-cursor.js';
import type { ReportFormat } from '../report.types';
import type { ReportExportRequest } from '../platform/dto/report-export-job.dto';
import type {
  ReportColumnInfo,
  ReportProvider,
  ReportRequester,
  ReportSelection,
  ReportTypeInfo,
} from '../platform/dto/report-platform.dto';
import {
  ReportProviderRegistry,
  reportInfo,
  validateFilterObject,
} from '../platform/report-provider.registry';
import {
  HELPDESK_REPORT_PERMISSION,
  HelpdeskDatePreset,
  HelpdeskReportFiltersDTO,
  HelpdeskTicketPriority,
  HelpdeskTicketStatus,
  REPORT_MODULE_HELPDESK,
  type HelpdeskReportCatalogItemDTO,
  type HelpdeskReportCatalogRequestDTO,
  type HelpdeskReportFilterOptionsDTO,
  type HelpdeskReportPage,
  type HelpdeskReportRequestDTO,
  type HelpdeskReportType,
} from './dto/helpdesk-report.dto';
import {
  HELPDESK_REPORT_DEFINITIONS,
  getHelpdeskReportDefinition,
} from './helpdesk-report.definitions';
import {
  DATE_PRESET_LABELS,
  HELPDESK_REPORT_MAX_PAGE_SIZE,
  PRIORITY_LABELS,
  STATUS_LABELS,
  buildHelpdeskReportQuery,
  filtersForStorage,
  parseHelpdeskReportFilters,
  resolveColumnKeys,
  selectableColumns,
  toFileRow,
  toJsonRow,
} from './helpdesk-report.query';

/** Ticket categories and closing reasons of the company ($1). */
const HELPDESK_FILTER_OPTIONS_SQL = `
SELECT 'categories' AS kind, helpdesk_category_id::text AS id,
  CONCAT(name, CASE WHEN is_active THEN '' ELSE ' (inactive)' END) AS label
  FROM helpdesk_categories
  WHERE organization_id::text = $1 AND deleted_at IS NULL
UNION ALL
SELECT 'closingReasons', helpdesk_closing_reason_id::text,
  CONCAT(reason, CASE WHEN is_active THEN '' ELSE ' (inactive)' END)
  FROM helpdesk_closing_reasons
  WHERE organization_id::text = $1 AND deleted_at IS NULL
ORDER BY 1, 3`;

/** Helpdesk reports; also the module's ReportProvider for the shared platform. */
@Injectable()
export class HelpdeskReportService implements ReportProvider, OnModuleInit {
  readonly module = REPORT_MODULE_HELPDESK;
  readonly basePath = 'reports/helpdesk';
  readonly permission = HELPDESK_REPORT_PERMISSION;
  private readonly logger = new Logger(HelpdeskReportService.name);

  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly registry?: ReportProviderRegistry,
  ) {}

  onModuleInit() {
    this.registry?.register(this);
  }

  reports(): ReportTypeInfo[] {
    return [...HELPDESK_REPORT_DEFINITIONS.values()].map((definition) => ({
      type: definition.type,
      title: definition.title,
      description: definition.description,
      schedulable: definition.schedulable !== false,
    }));
  }

  /** The report catalog shown on Helpdesk > Reports, with search and pagination. */
  catalog(dto: HelpdeskReportCatalogRequestDTO) {
    const search = dto.search?.trim().toLowerCase();
    const all: HelpdeskReportCatalogItemDTO[] = [...HELPDESK_REPORT_DEFINITIONS.values()]
      .map((definition) => ({
        type: definition.type,
        title: definition.title,
        description: definition.description,
        date_filter_label: definition.dateFilterLabel,
        filters: [...definition.filters],
        columns: selectableColumns(definition).map((column) => column.label),
        auto_run: definition.filters.length === 0,
        export_only: !!definition.exportOnly,
        schedulable: definition.schedulable !== false,
      }))
      .filter(
        (item) =>
          !search ||
          item.title.toLowerCase().includes(search) ||
          item.description.toLowerCase().includes(search),
      )
      .sort((a, b) => a.title.localeCompare(b.title));
    return {
      list: all.slice(dto.skip, dto.skip + dto.limit),
      total: all.length,
      page: dto.page,
      limit: dto.limit,
      pages: Math.max(1, Math.ceil(all.length / dto.limit)),
    };
  }

  columns(type: string): ReportColumnInfo[] {
    reportInfo(this, type);
    return selectableColumns(getHelpdeskReportDefinition(type as HelpdeskReportType)).map(
      (column) => ({ key: column.key, label: column.label, kind: column.kind }),
    );
  }

  async validateSelection(
    type: string,
    filters: Record<string, unknown>,
    columns?: readonly string[],
  ): Promise<ReportSelection> {
    reportInfo(this, type);
    const definition = getHelpdeskReportDefinition(type as HelpdeskReportType);
    const dto = await validateFilterObject(HelpdeskReportFiltersDTO, filters);
    parseHelpdeskReportFilters(definition, dto);
    const chosen = columns?.length ? resolveColumnKeys(definition, columns) : [];
    return { filters: filtersForStorage(dto), columns: chosen };
  }

  async filterOptions(companyId: string): Promise<HelpdeskReportFilterOptionsDTO> {
    const rows = (await this.dataSource.query(HELPDESK_FILTER_OPTIONS_SQL, [companyId])) as {
      kind: 'categories' | 'closingReasons';
      id: string;
      label: string;
    }[];
    const options = { categories: [], closingReasons: [] } as Pick<
      HelpdeskReportFilterOptionsDTO,
      'categories' | 'closingReasons'
    >;
    for (const row of rows) options[row.kind]?.push({ id: row.id, label: row.label || row.id });
    return {
      datePresets: Object.values(HelpdeskDatePreset).map((id) => ({
        id,
        label: DATE_PRESET_LABELS[id],
      })),
      statuses: Object.values(HelpdeskTicketStatus).map((id) => ({
        id,
        label: STATUS_LABELS[id],
      })),
      ...options,
      priorities: Object.values(HelpdeskTicketPriority).map((id) => ({
        id,
        label: PRIORITY_LABELS[id],
      })),
    };
  }

  /** Runs a report and returns one page of rows. */
  async run(
    type: HelpdeskReportType,
    companyId: string,
    dto: HelpdeskReportRequestDTO,
  ): Promise<HelpdeskReportPage> {
    const definition = getHelpdeskReportDefinition(type);
    if (definition.exportOnly)
      throw new BadRequestException(
        `${definition.title} can only be downloaded: POST /${this.basePath}/${type}/exports.`,
      );
    const filters = parseHelpdeskReportFilters(definition, dto);
    const columns = dto.columns ? resolveColumnKeys(definition, dto.columns.split(',')) : undefined;
    const limit = Math.min(dto.limit, HELPDESK_REPORT_MAX_PAGE_SIZE);
    const offset = (dto.page - 1) * limit;
    const query = buildHelpdeskReportQuery(definition, companyId, filters, { limit, offset });

    const startedAt = Date.now();
    const [rows, [{ total }]] = await Promise.all([
      this.dataSource.query(query.rows.sql, query.rows.params) as Promise<
        Record<string, unknown>[]
      >,
      this.dataSource.query(query.count.sql, query.count.params) as Promise<{ total: number }[]>,
    ]);
    this.logger.log(
      {
        event: 'helpdesk_report.run',
        report_type: type,
        company_id: companyId,
        page: dto.page,
        limit,
        rows: rows.length,
        total,
        filters: Object.keys(filtersForStorage(dto)),
        duration_ms: Date.now() - startedAt,
      },
      'Helpdesk report run',
    );

    return {
      list: rows.map((raw) => toJsonRow(definition, raw, columns)),
      total,
      page: dto.page,
      limit,
      pages: Math.max(1, Math.ceil(total / limit)),
    };
  }

  /**
   * Validates the filters now (so bad requests fail before a job exists) and
   * returns what the export runner needs to build the file later. Date
   * presets are resolved when the rows are read, so a scheduled run covers
   * the period ending on its run date.
   */
  async exportRequest(
    type: string,
    requester: ReportRequester,
    format: ReportFormat,
    filters: Record<string, unknown>,
    columnKeys?: readonly string[],
  ): Promise<ReportExportRequest> {
    reportInfo(this, type);
    const definition = getHelpdeskReportDefinition(type as HelpdeskReportType);
    const dto = await validateFilterObject(HelpdeskReportFiltersDTO, filters);
    parseHelpdeskReportFilters(definition, dto);
    const columns = resolveColumnKeys(definition, columnKeys);
    return {
      module: this.module,
      report_type: type,
      report_title: definition.title,
      filename_base: definition.filenameBase,
      format,
      filters: filtersForStorage(dto),
      columns,
      rows: () => {
        const parsed = parseHelpdeskReportFilters(definition, dto);
        const query = buildHelpdeskReportQuery(definition, requester.company_id, parsed);
        return openRawQueryCursor(this.dataSource, query.rows.sql, query.rows.params, {
          mapRow: (raw) => toFileRow(definition, raw, columns),
        });
      },
    };
  }
}
