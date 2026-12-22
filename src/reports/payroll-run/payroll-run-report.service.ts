import {
  BadRequestException,
  Injectable,
  Logger,
  NotFoundException,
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
import { reportTimeZone, todayIn } from '../helpdesk/helpdesk-report.query';
import {
  PayrollEmploymentStatus,
  type PayrollFilterOptionDTO,
  type PayrollReportCatalogRequestDTO,
} from '../payroll/dto/payroll-report.dto';
import type { PayrollComponentColumn } from '../payroll/dto/payroll-report-definition.dto';
import { componentColumns, financialYearOf, normaliseCode } from '../payroll/payroll-report.query';
import { COMPONENTS_SQL, FILTER_OPTIONS_SQL, displayName } from '../payroll/payroll-report.service';
import {
  PAYROLL_RUN_REPORT_PERMISSION,
  PayrollMonth,
  PayrollRunReportFiltersDTO,
  REPORT_MODULE_PAYROLL_RUN,
  RUN_DATE_PRESETS,
  type PayrollRunCatalogItemDTO,
  type PayrollRunFilterOptionsDTO,
  type PayrollRunReportPage,
  type PayrollRunReportRequestDTO,
} from './dto/payroll-run-report.dto';
import type {
  ParsedRunFilters,
  PayrollRunReportDefinition,
  RunSummaryContext,
  UnavailablePayrollRunReport,
} from './dto/payroll-run-report-definition.dto';
import {
  PAYROLL_RUN_REPORT_DEFINITIONS,
  UNAVAILABLE_PAYROLL_RUN_REPORTS,
  isComponentReport,
  periodLabel,
  runStaticColumns,
} from './payroll-run-report.definitions';
import {
  PAYROLL_RUN_REPORT_MAX_PAGE_SIZE,
  availableRunColumns,
  buildRunQuery,
  outputRunColumns,
  parseRunFilters,
  resolveRunColumnKeys,
  runFiltersForStorage,
  runRowValues,
  summaryRows,
  toRunFileRow,
  toRunJsonRow,
} from './payroll-run-report.query';

/** Finalized payroll months per pay group, for the Year / Month dropdowns. */
export const PAYROLL_MONTHS_SQL = `
SELECT DISTINCT c.pay_group_id::text AS pay_group_id, c.payroll_year AS year, c.payroll_month AS month
FROM payroll_employee_calculations c
WHERE c.organization_id = $1::uuid AND c.deleted_at IS NULL AND c.status = 'FINALIZED'
ORDER BY 2 DESC, 3 DESC`;

/** Bonus types and the financial years of their payouts (Earned Bonus dropdowns). */
const BONUS_OPTIONS_SQL = `
SELECT DISTINCT TRIM(b.bonus_type) AS bonus_type,
  to_char(COALESCE(b.payout_due_on, b.paid_on, b.created_at::date), 'YYYY-MM-DD') AS day
FROM employee_bonus b
WHERE b.company_id = $1::uuid AND b.deleted_at IS NULL AND b.status = 'active'
  AND NULLIF(TRIM(b.bonus_type), '') IS NOT NULL`;

/** Accounting codes per salary component (journal voucher and reconciliations). */
const ACCOUNTING_CODES_SQL = `
SELECT c.component_code, c.component_name, string_agg(DISTINCT a.accounting_code, ', ') AS accounting_code
FROM payroll_salary_component_accounting_code a
JOIN payroll_salary_component c ON c.payroll_salary_component_id = a.payroll_salary_component_id
WHERE a.organization_id = $1::uuid AND a.deleted_at IS NULL
GROUP BY c.component_code, c.component_name`;

const MONTHS = Object.values(PayrollMonth);
const DATE_PRESET_LABELS: Record<string, string> = {
  LAST_7_DAYS: 'Last 7 days',
  LAST_30_DAYS: 'Last 30 days',
  CUSTOM: 'Custom Range',
};
const financialYearLabel = (fy: string) => `APR ${fy.slice(0, 4)} - MAR ${fy.slice(5)}`;

type ComponentRow = Parameters<typeof componentColumns>[0][number];

/** Payroll run reports; also the module's ReportProvider for the shared platform. */
@Injectable()
export class PayrollRunReportService implements ReportProvider, OnModuleInit {
  readonly module: string = REPORT_MODULE_PAYROLL_RUN;
  readonly basePath: string = 'reports/payroll-run';
  readonly permission = PAYROLL_RUN_REPORT_PERMISSION;
  private readonly logger = new Logger(PayrollRunReportService.name);

  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly registry?: ReportProviderRegistry,
  ) {}

  onModuleInit() {
    this.registry?.register(this);
  }

  /** Reports this provider runs (the YTD reports provider overrides these). */
  protected get definitions(): ReadonlyMap<string, PayrollRunReportDefinition> {
    return PAYROLL_RUN_REPORT_DEFINITIONS;
  }

  /** Reports listed in the catalog without HRMS data. */
  protected get unavailableReports(): ReadonlyMap<string, UnavailablePayrollRunReport> {
    return UNAVAILABLE_PAYROLL_RUN_REPORTS;
  }

  protected definition(type: string): PayrollRunReportDefinition {
    const definition = this.definitions.get(type);
    if (!definition) throw new NotFoundException(`Unknown report "${type}".`);
    return definition;
  }

  /** Runnable reports only: views, downloads and schedules use these. */
  reports(): ReportTypeInfo[] {
    return [...this.definitions.values()].map((definition) => ({
      type: definition.type,
      title: definition.title,
      description: definition.description,
      schedulable: definition.schedulable !== false,
      formats: [...definition.formats],
    }));
  }

  /** The Payroll Run Reports catalog, with search and pagination. */
  catalog(dto: PayrollReportCatalogRequestDTO) {
    const search = dto.search?.trim().toLowerCase();
    const runnable: PayrollRunCatalogItemDTO[] = [...this.definitions.values()].map(
      (definition) => ({
        type: definition.type,
        title: definition.title,
        description: definition.description,
        available: true,
        unavailable_reason: null,
        filters: [...definition.filters],
        required_filters: [...definition.requiredFilters],
        columns: runStaticColumns(definition)
          .filter((column) => !column.detailOf)
          .map((column) => column.label),
        formats: [...definition.formats],
        schedulable: definition.schedulable !== false,
        output: definition.output,
      }),
    );
    const unavailable: PayrollRunCatalogItemDTO[] = [...this.unavailableReports.values()].map(
      (report) => ({
        type: report.type,
        title: report.title,
        description: report.description,
        available: false,
        unavailable_reason: report.reason,
        filters: [...report.filters],
        required_filters: [...report.requiredFilters],
        columns: [...report.columns],
        formats: [...report.formats],
        schedulable: false,
        output: 'download',
      }),
    );
    const all = [...runnable, ...unavailable]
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

  /** Throws 501 for a report HRMS has no data for. */
  assertAvailable(type: string): never | void {
    const report = this.unavailableReports.get(type);
    if (report)
      throw new NotImplementedException(`${report.title} is not available yet: ${report.reason}`);
  }

  /** Standard columns (no company components); see companyColumns for the full list. */
  columns(type: string): ReportColumnInfo[] {
    reportInfo(this, type);
    return availableRunColumns(this.definition(type), []).map(({ key, label, kind, hidden }) => ({
      key,
      label,
      kind,
      default_visible: !hidden,
    }));
  }

  /** Every column for the company: standard ones plus its earning salary components. */
  async companyColumns(type: string, requester: ReportRequester): Promise<ReportColumnInfo[]> {
    reportInfo(this, type);
    const definition = this.definition(type);
    const components = await this.components(definition, requester.company_id);
    return availableRunColumns(definition, components).map(({ key, label, kind, hidden }) => ({
      key,
      label,
      kind,
      default_visible: !hidden,
    }));
  }

  async validateSelection(
    type: string,
    filters: Record<string, unknown>,
    columns?: readonly string[],
  ): Promise<ReportSelection> {
    reportInfo(this, type);
    const definition = this.definition(type);
    const dto = await validateFilterObject(PayrollRunReportFiltersDTO, filters);
    parseRunFilters(definition, dto);
    return {
      filters: runFiltersForStorage(dto),
      columns: resolveRunColumnKeys(definition, columns),
    };
  }

  async filterOptions(companyId: string): Promise<PayrollRunFilterOptionsDTO> {
    const [rows, months, bonuses] = await Promise.all([
      this.dataSource.query(FILTER_OPTIONS_SQL, [companyId]) as Promise<
        {
          kind:
            | 'payGroups'
            | 'jobTitles'
            | 'costCenters'
            | 'businessUnits'
            | 'departments'
            | 'locations';
          id: string;
          label: string;
          country: string | null;
          currency: string | null;
        }[]
      >,
      this.dataSource.query(PAYROLL_MONTHS_SQL, [companyId]) as Promise<
        { pay_group_id: string; year: number; month: number }[]
      >,
      this.dataSource.query(BONUS_OPTIONS_SQL, [companyId]) as Promise<
        { bonus_type: string; day: string }[]
      >,
    ]);
    const result: PayrollRunFilterOptionsDTO = {
      countries: [],
      payGroups: [],
      payrollMonths: months.map((row) => ({
        pay_group_id: row.pay_group_id,
        year: String(row.year),
        month: MONTHS[Number(row.month) - 1],
        label: periodLabel({ year: Number(row.year), month: Number(row.month) }),
      })),
      financialYears: [],
      bonusTypes: [],
      bonusCycles: [],
      datePresets: RUN_DATE_PRESETS.map((id) => ({ id, label: DATE_PRESET_LABELS[id] })),
      employmentStatuses: [
        { id: PayrollEmploymentStatus.WORKING, label: 'Working' },
        { id: PayrollEmploymentStatus.RELIEVED, label: 'Relieved' },
      ],
      jobTitles: [],
      costCenters: [],
      businessUnits: [],
      departments: [],
      locations: [],
    };
    const countries = new Map<string, string>();
    for (const row of rows) {
      if (row.kind !== 'payGroups') {
        result[row.kind].push({ id: row.id, label: row.label });
        continue;
      }
      result.payGroups.push({
        id: row.id,
        label: row.label,
        country: row.country,
        currency: row.currency,
      });
      if (row.country) countries.set(row.country, displayName('region', row.country));
    }
    result.countries = [...countries].map(([id, label]) => ({ id, label }));
    const years = new Set(
      months.map((row) => financialYearOf(`${row.year}-${String(row.month).padStart(2, '0')}-01`)),
    );
    result.financialYears = this.yearOptions(years);
    const types = new Map<string, PayrollFilterOptionDTO>();
    const cycles = new Set<string>();
    for (const row of bonuses) {
      const key = row.bonus_type.toLowerCase();
      if (!types.has(key)) types.set(key, { id: row.bonus_type, label: row.bonus_type });
      if (row.day) cycles.add(financialYearOf(row.day));
    }
    result.bonusTypes = [...types.values()].sort((a, b) => a.label.localeCompare(b.label));
    result.bonusCycles = this.yearOptions(cycles);
    return result;
  }

  /** Runs a report and returns one page of rows with the headings for the filters. */
  async run(
    type: string,
    companyId: string,
    dto: PayrollRunReportRequestDTO,
  ): Promise<PayrollRunReportPage> {
    const definition = this.definition(type);
    const parsed = parseRunFilters(definition, dto);
    const chosen = dto.columns
      ? resolveRunColumnKeys(definition, dto.columns.split(','))
      : undefined;
    const components = await this.components(definition, companyId);
    const columns = outputRunColumns(definition, chosen, components, parsed);
    const limit = Math.min(dto.limit, PAYROLL_RUN_REPORT_MAX_PAGE_SIZE);
    const offset = (dto.page - 1) * limit;
    const startedAt = Date.now();

    let list: Record<string, string | number | null>[];
    let total: number;
    let summary: Record<string, number> | undefined;
    if (definition.summarise) {
      const rows = await this.summary(definition, companyId, parsed, components);
      total = rows.length;
      if (definition.tiles) summary = roundAll(definition.tiles(rows));
      list = rows
        .slice(offset, offset + limit)
        .map((row) => toRunJsonRow(definition, row, columns));
    } else {
      const query = buildRunQuery(definition, companyId, parsed, { limit, offset });
      const [raws, [count], buckets] = await Promise.all([
        this.dataSource.query(query.rows.sql, query.rows.params) as Promise<
          Record<string, unknown>[]
        >,
        this.dataSource.query(query.count.sql, query.count.params) as Promise<{ total: number }[]>,
        query.counts
          ? (this.dataSource.query(query.counts.sql, query.counts.params) as Promise<
              { bucket: string; total: number }[]
            >)
          : Promise.resolve(undefined),
      ]);
      total = count.total;
      list = raws.map((raw) =>
        toRunJsonRow(definition, runRowValues(definition, raw, components, parsed), columns),
      );
      if (buckets) summary = headCountSummary(buckets);
      if (definition.totals || definition.tiles)
        summary = await this.totals(definition, companyId, parsed, components);
    }
    this.logger.log(
      {
        event: `${this.module.toLowerCase()}_report.run`,
        report_type: type,
        company_id: companyId,
        page: dto.page,
        limit,
        rows: list.length,
        total,
        filters: Object.keys(runFiltersForStorage(dto)),
        duration_ms: Date.now() - startedAt,
      },
      'Payroll run report run',
    );
    return {
      list,
      total,
      page: dto.page,
      limit,
      pages: Math.max(1, Math.ceil(total / limit)),
      columns: columns.map(({ key, label }) => ({ key, label })),
      ...(summary ? { summary } : {}),
    };
  }

  /**
   * Validates the filters and format now (so bad requests fail before a job
   * exists) and returns what the export runner needs to build the file later.
   * Component columns are the company's at this moment; date presets are
   * resolved when the rows are read.
   */
  async exportRequest(
    type: string,
    requester: ReportRequester,
    format: ReportFormat,
    filters: Record<string, unknown>,
    columnKeys?: readonly string[],
  ): Promise<ReportExportRequest> {
    reportInfo(this, type);
    const definition = this.definition(type);
    if (!definition.formats.includes(format))
      throw new BadRequestException(
        `${definition.title} can be downloaded as: ${definition.formats.join(', ')}.`,
      );
    const dto = await validateFilterObject(PayrollRunReportFiltersDTO, filters);
    const parsed = parseRunFilters(definition, dto);
    const chosen = resolveRunColumnKeys(definition, columnKeys);
    const components = await this.components(definition, requester.company_id);
    const columns = outputRunColumns(definition, chosen, components, parsed);
    return {
      module: this.module,
      report_type: type,
      report_title: definition.title,
      filename_base: definition.filenameBase,
      format,
      filters: runFiltersForStorage(dto),
      columns: columns.map((column) => column.key),
      rows: async () => {
        const current = parseRunFilters(definition, dto);
        if (definition.summarise) {
          const rows = await this.summary(definition, requester.company_id, current, components);
          return (async function* () {
            for (const row of rows) yield toRunFileRow(row, columns);
          })();
        }
        const query = buildRunQuery(definition, requester.company_id, current);
        return openRawQueryCursor(this.dataSource, query.rows.sql, query.rows.params, {
          mapRow: (raw) =>
            toRunFileRow(runRowValues(definition, raw, components, current), columns),
        });
      },
    };
  }

  /** All rows of a summary report (reconciliations, journal voucher, employee reconciliation). */
  protected async summary(
    definition: PayrollRunReportDefinition,
    companyId: string,
    filters: ParsedRunFilters,
    components: PayrollComponentColumn[],
  ) {
    const query = buildRunQuery(definition, companyId, filters);
    const [raws, codes] = await Promise.all([
      this.dataSource.query(query.rows.sql, query.rows.params) as Promise<
        Record<string, unknown>[]
      >,
      this.dataSource.query(ACCOUNTING_CODES_SQL, [companyId]) as Promise<
        { component_code: string; component_name: string; accounting_code: string }[]
      >,
    ]);
    const accountingCodes = new Map<string, string>();
    for (const row of codes) {
      for (const key of [normaliseCode(row.component_code), normaliseCode(row.component_name)])
        if (key && !accountingCodes.has(key)) accountingCodes.set(key, row.accounting_code);
    }
    for (const component of components) {
      const codeOf = accountingCodes.get(component.code);
      if (codeOf) accountingCodes.set(component.key, codeOf);
    }
    const ctx: RunSummaryContext = { filters, components, accountingCodes };
    return summaryRows(definition, raws, ctx);
  }

  /**
   * Summary tiles over every row of the report: the definition's money
   * columns summed (`totals`) and its own tiles (`tiles`).
   */
  protected async totals(
    definition: PayrollRunReportDefinition,
    companyId: string,
    filters: ParsedRunFilters,
    components: PayrollComponentColumn[],
  ): Promise<Record<string, number>> {
    const query = buildRunQuery(definition, companyId, filters);
    const raws = (await this.dataSource.query(query.rows.sql, query.rows.params)) as Record<
      string,
      unknown
    >[];
    const rows = raws.map((raw) => runRowValues(definition, raw, components, filters));
    const sums = Object.fromEntries(Object.keys(definition.totals ?? {}).map((key) => [key, 0]));
    for (const values of rows)
      for (const [key, column] of Object.entries(definition.totals ?? {}))
        sums[key] += Number(values[column] ?? 0);
    const all = { ...sums, ...(definition.tiles ? definition.tiles(rows) : {}) };
    return Object.fromEntries(
      Object.entries(all).map(([key, value]) => [key, Math.round(value * 100) / 100]),
    );
  }

  /** The company's salary components, for reports that show or group by them. */
  protected async components(
    definition: PayrollRunReportDefinition,
    companyId: string,
  ): Promise<PayrollComponentColumn[]> {
    if (!isComponentReport(definition)) return [];
    const rows = (await this.dataSource.query(COMPONENTS_SQL, [companyId])) as ComponentRow[];
    return componentColumns(rows);
  }

  protected yearOptions(years: Set<string>): PayrollFilterOptionDTO[] {
    if (!years.size) years.add(financialYearOf(todayIn(reportTimeZone())));
    return [...years]
      .sort()
      .reverse()
      .map((id) => ({ id, label: financialYearLabel(id) }));
  }
}

/** TOTAL COUNT, NEW INCLUSIONS and NEW EXCLUSIONS of the Head Count report. */
function headCountSummary(buckets: { bucket: string; total: number }[]) {
  const count = (bucket: string) => buckets.find((b) => b.bucket === bucket)?.total ?? 0;
  return {
    total_count: count('Existing') + count('New Inclusion'),
    new_inclusions: count('New Inclusion'),
    new_exclusions: count('New Exclusion'),
  };
}

/** Tiles rounded to paise. */
function roundAll(values: Record<string, number>) {
  return Object.fromEntries(
    Object.entries(values).map(([key, value]) => [key, Math.round(value * 100) / 100]),
  );
}
