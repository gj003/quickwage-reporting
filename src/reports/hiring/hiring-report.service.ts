import {
  BadRequestException,
  Injectable,
  Logger,
  NotImplementedException,
  type OnModuleInit,
} from '@nestjs/common';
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
  HIRING_DATE_PRESET_LABELS,
  HIRING_REPORT_PERMISSION,
  HIRING_SECTION_LABELS,
  HiringDatePreset,
  HiringInsightType,
  HiringReportFiltersDTO,
  REPORT_MODULE_HIRING,
  type HiringCatalogItemDTO,
  type HiringChartDTO,
  type HiringFilterOptionsDTO,
  type HiringInsightPage,
  type HiringReportCatalogRequestDTO,
  type HiringReportRequestDTO,
} from './dto/hiring-report.dto';
import type {
  HiringChartSpec,
  HiringInsightDefinition,
  HiringSummaryRow,
} from './dto/hiring-report-definition.dto';
import {
  HIRING_INSIGHT_DEFINITIONS,
  UNAVAILABLE_HIRING_INSIGHTS,
  getHiringInsightDefinition,
} from './hiring-report.definitions';
import {
  HIRING_REPORT_MAX_PAGE_SIZE,
  buildHiringSummaryQuery,
  buildHiringTableQuery,
  filtersForStorage,
  parseHiringReportFilters,
  resolveColumnKeys,
  toFileRow,
  toJsonRow,
  toSummaryRow,
} from './hiring-report.query';

const FORMATS: ReportFormat[] = ['xlsx', 'pdf'];

/**
 * Dropdown options of the company ($1): departments, jobs, the recruiters of
 * its jobs, and source names (configured sources and those typed on candidates).
 */
const FILTER_OPTIONS_SQL = `
SELECT 'departments' AS kind, d.id::text AS id, d.name AS label
  FROM departments d WHERE d.company_id = $1::uuid AND d.deleted_at IS NULL
UNION ALL
SELECT 'jobs', j.job_listing_id::text,
  CONCAT(j.job_title, ' (', j.job_code, ')', CASE WHEN j.status IN ('PUBLISHED', 'HOLD') THEN '' ELSE ' - ' || INITCAP(j.status) END)
  FROM job_listings j WHERE j.company_id = $1::uuid AND j.deleted_at IS NULL
UNION ALL
SELECT DISTINCT 'recruiters', u.user_id::text,
  COALESCE(NULLIF(TRIM(CONCAT_WS(' ', ui.first_name, ui.last_name)), ''), u.email)
  FROM job_listings j
  CROSS JOIN LATERAL unnest(j.recruiter_ids) AS rec(user_id)
  JOIN "user" u ON u.user_id = rec.user_id
  LEFT JOIN user_info ui ON ui.user_id = u.user_id AND ui.deleted_at IS NULL
  WHERE j.company_id = $1::uuid AND j.deleted_at IS NULL
UNION ALL
SELECT DISTINCT 'sources', name, name FROM (
  SELECT rs.name FROM recruitment_sources rs
  WHERE rs.company_id = $1::uuid AND rs.deleted_at IS NULL
  UNION
  SELECT CASE WHEN TRIM(c.source) ~ '^[A-Z0-9_]+$' THEN INITCAP(REPLACE(TRIM(c.source), '_', ' ')) ELSE TRIM(c.source) END
  FROM candidates c
  WHERE c.company_id = $1::uuid AND c.deleted_at IS NULL AND NULLIF(TRIM(c.source), '') IS NOT NULL
    AND NOT EXISTS (
      SELECT 1 FROM recruitment_sources rs
      WHERE rs.company_id = $1::uuid AND rs.deleted_at IS NULL
        AND (LOWER(rs.name) = LOWER(TRIM(c.source)) OR LOWER(rs.source_code) = LOWER(TRIM(c.source)))
    )
) s WHERE name NOT LIKE '%,%'
ORDER BY 1, 3`;

/** Chart data from the summary rows (see HiringChartSpec). */
export function buildChart(spec: HiringChartSpec, rows: HiringSummaryRow[]): HiringChartDTO {
  if (spec.pivot) {
    const totals = rows[0] ?? {};
    return {
      kind: spec.kind,
      title: spec.title,
      category_key: spec.category,
      series: [{ key: 'value', label: spec.title }],
      value_format: spec.format,
      data: spec.series.map((series) => ({
        [spec.category]: series.label,
        key: series.key,
        value: Number(totals[series.key] ?? 0),
      })),
    };
  }
  const data = (spec.limit ? rows.slice(0, spec.limit) : rows).map((row) =>
    Object.fromEntries([
      [spec.category, row[spec.category]],
      ...spec.series.map((series) => [series.key, row[series.key] ?? 0]),
    ]),
  );
  return {
    kind: spec.kind,
    title: spec.title,
    category_key: spec.category,
    series: spec.series.map((series) => ({ ...series })),
    value_format: spec.format,
    data,
  };
}

/** Hire > Insights; also the module's ReportProvider for the shared platform. */
@Injectable()
export class HiringReportService implements ReportProvider, OnModuleInit {
  readonly module = REPORT_MODULE_HIRING;
  readonly basePath = 'reports/hiring';
  readonly permission = HIRING_REPORT_PERMISSION;
  private readonly logger = new Logger(HiringReportService.name);

  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly registry?: ReportProviderRegistry,
  ) {}

  onModuleInit() {
    this.registry?.register(this);
  }

  /** Runnable insights only: downloads, views and schedules use these. */
  reports(): ReportTypeInfo[] {
    return [...HIRING_INSIGHT_DEFINITIONS.values()].map((definition) => ({
      type: definition.type,
      title: definition.title,
      description: definition.description,
      schedulable: true,
      formats: [...FORMATS],
    }));
  }

  /** The insights navigation (in its order), with search and pagination. */
  catalog(dto: HiringReportCatalogRequestDTO) {
    const search = dto.search?.trim().toLowerCase();
    const runnable: HiringCatalogItemDTO[] = [...HIRING_INSIGHT_DEFINITIONS.values()].map(
      (definition) => ({
        type: definition.type,
        title: definition.title,
        description: definition.description,
        section: definition.section,
        section_label: HIRING_SECTION_LABELS[definition.section],
        available: true,
        unavailable_reason: null,
        date_filter_label: definition.dateFilterLabel,
        filters: [...definition.filters],
        required_filters: [...(definition.requiredFilters ?? [])],
        chart_kind: definition.chart.kind,
        columns: definition.table.columns.map((column) => column.label),
        schedulable: true,
      }),
    );
    const unavailable: HiringCatalogItemDTO[] = [...UNAVAILABLE_HIRING_INSIGHTS.values()].map(
      (insight) => ({
        type: insight.type,
        title: insight.title,
        description: insight.description,
        section: insight.section,
        section_label: HIRING_SECTION_LABELS[insight.section],
        available: false,
        unavailable_reason: insight.reason,
        date_filter_label: null,
        filters: [],
        required_filters: [],
        chart_kind: null,
        columns: [],
        schedulable: false,
      }),
    );
    const sections = Object.keys(HIRING_SECTION_LABELS);
    const types = Object.values(HiringInsightType);
    const navOrder = (item: HiringCatalogItemDTO) =>
      sections.indexOf(item.section) * 1000 + types.indexOf(item.type);
    const all = [...runnable, ...unavailable]
      .filter(
        (item) =>
          !search ||
          item.title.toLowerCase().includes(search) ||
          item.description.toLowerCase().includes(search) ||
          item.section_label.toLowerCase().includes(search),
      )
      .sort((a, b) => navOrder(a) - navOrder(b));
    return {
      list: all.slice(dto.skip, dto.skip + dto.limit),
      total: all.length,
      page: dto.page,
      limit: dto.limit,
      pages: Math.max(1, Math.ceil(all.length / dto.limit)),
    };
  }

  /** Throws 501 for an insight HRMS has no data for. */
  assertAvailable(type: HiringInsightType): void {
    const insight = UNAVAILABLE_HIRING_INSIGHTS.get(type);
    if (insight)
      throw new NotImplementedException(`${insight.title} is not available yet: ${insight.reason}`);
  }

  columns(type: string): ReportColumnInfo[] {
    reportInfo(this, type);
    return getHiringInsightDefinition(type as HiringInsightType).table.columns.map((column) => ({
      key: column.key,
      label: column.label,
      kind: column.kind,
    }));
  }

  async validateSelection(
    type: string,
    filters: Record<string, unknown>,
    columns?: readonly string[],
  ): Promise<ReportSelection> {
    reportInfo(this, type);
    const definition = getHiringInsightDefinition(type as HiringInsightType);
    const dto = await validateFilterObject(HiringReportFiltersDTO, filters);
    parseHiringReportFilters(definition, dto);
    const chosen = columns?.length ? resolveColumnKeys(definition, columns) : [];
    return { filters: filtersForStorage(dto), columns: chosen };
  }

  async filterOptions(companyId: string): Promise<HiringFilterOptionsDTO> {
    const rows = (await this.dataSource.query(FILTER_OPTIONS_SQL, [companyId])) as {
      kind: 'departments' | 'jobs' | 'recruiters' | 'sources';
      id: string;
      label: string;
    }[];
    const result: HiringFilterOptionsDTO = {
      datePresets: Object.values(HiringDatePreset).map((id) => ({
        id,
        label: HIRING_DATE_PRESET_LABELS[id],
      })),
      departments: [],
      jobs: [],
      recruiters: [],
      sources: [],
    };
    for (const row of rows) result[row.kind]?.push({ id: row.id, label: row.label || row.id });
    return result;
  }

  /** Runs an insight: one page of the statistics table, plus the chart and highlights. */
  async run(
    type: HiringInsightType,
    companyId: string,
    dto: HiringReportRequestDTO,
  ): Promise<HiringInsightPage> {
    this.assertAvailable(type);
    const definition = getHiringInsightDefinition(type);
    const filters = parseHiringReportFilters(definition, dto);
    const columns = dto.columns ? resolveColumnKeys(definition, dto.columns.split(',')) : undefined;
    const limit = Math.min(dto.limit, HIRING_REPORT_MAX_PAGE_SIZE);
    const offset = (dto.page - 1) * limit;
    const query = buildHiringTableQuery(definition, companyId, filters, {
      page: { limit, offset },
    });
    const withInsights = dto.insights !== 'false';

    const startedAt = Date.now();
    const [rows, [{ total }], summary] = await Promise.all([
      this.dataSource.query(query.rows.sql, query.rows.params) as Promise<
        Record<string, unknown>[]
      >,
      this.dataSource.query(query.count.sql, query.count.params) as Promise<{ total: number }[]>,
      withInsights ? this.summary(definition, companyId, filters) : Promise.resolve(null),
    ]);
    this.logger.log(
      {
        event: 'hiring_insight.run',
        report_type: type,
        company_id: companyId,
        page: dto.page,
        limit,
        rows: rows.length,
        total,
        insights: withInsights,
        filters: Object.keys(filtersForStorage(dto)),
        duration_ms: Date.now() - startedAt,
      },
      'Hiring insight run',
    );

    const byKey = new Map(definition.table.columns.map((column) => [column.key, column]));
    return {
      type: definition.type,
      title: definition.title,
      section: definition.section,
      period:
        definition.dateFilterLabel && filters.from_date && filters.to_date
          ? { from_date: filters.from_date, to_date: filters.to_date }
          : null,
      generated_at: new Date().toISOString(),
      insights: summary
        ? {
            chart: buildChart(definition.chart, summary),
            highlights: definition.highlights(summary),
          }
        : null,
      columns: (columns ?? [...byKey.keys()]).map((key) => {
        const column = byKey.get(key)!;
        return { key: column.key, label: column.label, kind: column.kind };
      }),
      list: rows.map((raw) => toJsonRow(definition, raw, columns)),
      total,
      page: dto.page,
      limit,
      pages: Math.max(1, Math.ceil(total / limit)),
    };
  }

  private async summary(
    definition: HiringInsightDefinition,
    companyId: string,
    filters: ReturnType<typeof parseHiringReportFilters>,
  ): Promise<HiringSummaryRow[]> {
    const query = buildHiringSummaryQuery(definition, companyId, filters);
    const rows = (await this.dataSource.query(query.sql, query.params)) as Record<
      string,
      unknown
    >[];
    const aggregation = definition.summary ?? definition.table;
    return rows.map((raw) => toSummaryRow(aggregation, raw));
  }

  /**
   * Validates the filters and format now (so bad requests fail before a job
   * exists) and returns what the export runner needs to build the file
   * (the statistics table). Date presets are resolved when the rows are
   * read, so a scheduled run covers the period ending on its run date.
   */
  async exportRequest(
    type: string,
    requester: ReportRequester,
    format: ReportFormat,
    filters: Record<string, unknown>,
    columnKeys?: readonly string[],
  ): Promise<ReportExportRequest> {
    reportInfo(this, type);
    const definition = getHiringInsightDefinition(type as HiringInsightType);
    if (!FORMATS.includes(format))
      throw new BadRequestException(
        `${definition.title} can be downloaded as: ${FORMATS.join(', ')}.`,
      );
    const dto = await validateFilterObject(HiringReportFiltersDTO, filters);
    parseHiringReportFilters(definition, dto);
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
        const parsed = parseHiringReportFilters(definition, dto);
        const query = buildHiringTableQuery(definition, requester.company_id, parsed);
        return openRawQueryCursor(this.dataSource, query.rows.sql, query.rows.params, {
          mapRow: (raw) => toFileRow(definition, raw, columns),
        });
      },
    };
  }
}
