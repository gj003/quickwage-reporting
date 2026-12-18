import { Injectable, Logger, type OnModuleInit } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import type { DataSource } from 'typeorm';
import { openRawQueryCursor } from '../raw-query-cursor.js';
import { FILTER_OPTIONS_SQL, toFilterOptions } from '../employee/employee-filter-options.query.js';
import {
  ExpensePaymentMode,
  ExpenseReportStatus,
  type ExpenseReportCatalogItemDTO,
  EXPENSE_REPORT_PERMISSION,
  ExpenseReportFiltersDTO,
  REPORT_MODULE_EXPENSE,
  type ExpenseReportCatalogRequestDTO,
  type ExpenseReportFilterOptionsDTO,
  type ExpenseReportPage,
  type ExpenseReportRequestDTO,
  type ExpenseReportType,
} from './dto/expense-report.dto';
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
  EXPENSE_REPORT_DEFINITIONS,
  getExpenseReportDefinition,
} from './expense-report.definitions';
import {
  EXPENSE_REPORT_MAX_PAGE_SIZE,
  buildExpenseReportQuery,
  filtersForStorage,
  parseExpenseReportFilters,
  paymentModeLabel,
  resolveColumnKeys,
  selectableColumns,
  statusLabel,
  toFileRow,
  toJsonRow,
} from './expense-report.query';

/** Expense-specific dropdown options; all bound to the company ($1). */
const EXPENSE_FILTER_OPTIONS_SQL = `
SELECT 'costCenters' AS kind, id::text AS id, name AS label FROM cost_centers
  WHERE company_id = $1::uuid AND deleted_at IS NULL
UNION ALL
SELECT DISTINCT 'projects', i.project_id::text, COALESCE(pn.field_value, i.project_id::text)
  FROM expense_claim_items i
  -- One pass over the custom fields, hash-joined: HRMS has no index on expense_claim_item_id.
  LEFT JOIN (
    SELECT DISTINCT ON (cf.expense_claim_item_id) cf.expense_claim_item_id, cf.field_value
    FROM expense_claim_custom_field_values cf
    WHERE cf.company_id = $1::uuid AND cf.deleted_at IS NULL
      AND lower(cf.field_name) IN ('project', 'project name', 'project_name')
      AND NULLIF(TRIM(cf.field_value), '') IS NOT NULL
    ORDER BY cf.expense_claim_item_id
  ) pn ON pn.expense_claim_item_id = i.expense_claim_item_id
  WHERE i.company_id = $1::uuid AND i.deleted_at IS NULL AND i.project_id IS NOT NULL
UNION
SELECT 'currencies', UPPER(currency), UPPER(currency) FROM (
  SELECT claim_currency AS currency FROM expense_claims WHERE company_id = $1::uuid AND deleted_at IS NULL
  UNION SELECT currency FROM expense_claim_items WHERE company_id = $1::uuid AND deleted_at IS NULL
  UNION SELECT currency FROM expense_advance_requests WHERE company_id = $1::uuid AND deleted_at IS NULL
) currencies WHERE NULLIF(TRIM(currency), '') IS NOT NULL
ORDER BY 1, 3`;

/** Expense & Advance reports; also the module's ReportProvider for the shared platform. */
@Injectable()
export class ExpenseReportService implements ReportProvider, OnModuleInit {
  readonly module = REPORT_MODULE_EXPENSE;
  readonly basePath = 'reports/expenses';
  readonly permission = EXPENSE_REPORT_PERMISSION;
  private readonly logger = new Logger(ExpenseReportService.name);

  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly registry?: ReportProviderRegistry,
  ) {}

  onModuleInit() {
    this.registry?.register(this);
  }

  reports(): ReportTypeInfo[] {
    return [...EXPENSE_REPORT_DEFINITIONS.values()].map((definition) => ({
      type: definition.type,
      title: definition.title,
      description: definition.description,
    }));
  }

  /** The report catalog shown on Reports Home, with search and pagination. */
  catalog(dto: ExpenseReportCatalogRequestDTO) {
    const search = dto.search?.trim().toLowerCase();
    const all: ExpenseReportCatalogItemDTO[] = [...EXPENSE_REPORT_DEFINITIONS.values()]
      .map((definition) => ({
        type: definition.type,
        title: definition.title,
        description: definition.description,
        date_filter_label: definition.dateFilterLabel,
        filters: [...definition.filters],
        columns: definition.columns.filter((c) => !c.fileHidden).map((c) => c.label),
      }))
      .filter(
        (item) =>
          !search ||
          item.title.toLowerCase().includes(search) ||
          item.description.toLowerCase().includes(search),
      )
      .sort((a, b) => a.title.localeCompare(b.title));
    const list = all.slice(dto.skip, dto.skip + dto.limit);
    return {
      list,
      total: all.length,
      page: dto.page,
      limit: dto.limit,
      pages: Math.max(1, Math.ceil(all.length / dto.limit)),
    };
  }

  columns(type: string): ReportColumnInfo[] {
    reportInfo(this, type);
    return selectableColumns(getExpenseReportDefinition(type as ExpenseReportType)).map(
      (column) => ({ key: column.key, label: column.label, kind: column.kind }),
    );
  }

  async validateSelection(
    type: string,
    filters: Record<string, unknown>,
    columns?: readonly string[],
  ): Promise<ReportSelection> {
    reportInfo(this, type);
    const definition = getExpenseReportDefinition(type as ExpenseReportType);
    const dto = await validateFilterObject(ExpenseReportFiltersDTO, filters);
    parseExpenseReportFilters(definition, dto);
    const chosen = columns?.length ? resolveColumnKeys(definition, columns) : [];
    return { filters: filtersForStorage(dto), columns: chosen };
  }

  async filterOptions(companyId: string): Promise<ExpenseReportFilterOptionsDTO> {
    const [orgRows, expenseRows] = await Promise.all([
      this.dataSource.query(FILTER_OPTIONS_SQL, [companyId]),
      this.dataSource.query(EXPENSE_FILTER_OPTIONS_SQL, [companyId]),
    ]);
    const org = toFilterOptions(orgRows);
    const expense = { costCenters: [], projects: [], currencies: [] } as Record<
      'costCenters' | 'projects' | 'currencies',
      { id: string; label: string }[]
    >;
    for (const row of expenseRows as { kind: keyof typeof expense; id: string; label: string }[]) {
      const list = expense[row.kind];
      if (list && !list.some((option) => option.id === row.id))
        list.push({ id: row.id, label: row.label || row.id });
    }
    return {
      ...org,
      ...expense,
      statuses: Object.values(ExpenseReportStatus).map((id) => ({ id, label: statusLabel(id) })),
      paymentModes: Object.values(ExpensePaymentMode).map((id) => ({
        id,
        label: paymentModeLabel(id),
      })),
    };
  }

  /** Runs a report and returns one page of rows. */
  async run(
    type: ExpenseReportType,
    companyId: string,
    dto: ExpenseReportRequestDTO,
  ): Promise<ExpenseReportPage> {
    const definition = getExpenseReportDefinition(type);
    const filters = parseExpenseReportFilters(definition, dto);
    const columns = dto.columns ? resolveColumnKeys(definition, dto.columns.split(',')) : undefined;
    const limit = Math.min(dto.limit, EXPENSE_REPORT_MAX_PAGE_SIZE);
    const offset = (dto.page - 1) * limit;
    const query = buildExpenseReportQuery(definition, companyId, filters, { limit, offset });

    const startedAt = Date.now();
    const [rows, [{ total }]] = await Promise.all([
      this.dataSource.query(query.rows.sql, query.rows.params) as Promise<
        Record<string, unknown>[]
      >,
      this.dataSource.query(query.count.sql, query.count.params) as Promise<{ total: number }[]>,
    ]);
    this.logger.log(
      {
        event: 'expense_report.run',
        report_type: type,
        company_id: companyId,
        page: dto.page,
        limit,
        rows: rows.length,
        total,
        filters: Object.keys(filtersForStorage(dto)),
        duration_ms: Date.now() - startedAt,
      },
      'Expense report run',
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
   * returns what the export runner needs to build the file later.
   */
  async exportRequest(
    type: string,
    requester: ReportRequester,
    format: ReportFormat,
    filters: Record<string, unknown>,
    columnKeys?: readonly string[],
  ): Promise<ReportExportRequest> {
    reportInfo(this, type);
    const definition = getExpenseReportDefinition(type as ExpenseReportType);
    const dto = await validateFilterObject(ExpenseReportFiltersDTO, filters);
    const parsed = parseExpenseReportFilters(definition, dto);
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
        const query = buildExpenseReportQuery(definition, requester.company_id, parsed);
        return openRawQueryCursor(this.dataSource, query.rows.sql, query.rows.params, {
          mapRow: (raw) => toFileRow(definition, raw, columns),
        });
      },
    };
  }
}
