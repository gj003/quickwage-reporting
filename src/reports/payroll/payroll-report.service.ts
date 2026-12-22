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
import { reportTimeZone, todayIn } from '../helpdesk/helpdesk-report.query';
import {
  PAYROLL_REPORT_PERMISSION,
  PayrollAmountFrequency,
  PayrollDatePreset,
  PayrollEmploymentStatus,
  PayrollRemunerationType,
  PayrollReportFiltersDTO,
  PayrollReportType,
  REPORT_MODULE_PAYROLL,
  type PayrollReportCatalogItemDTO,
  type PayrollReportCatalogRequestDTO,
  type PayrollReportFilterOptionsDTO,
  type PayrollReportPage,
  type PayrollReportRequestDTO,
} from './dto/payroll-report.dto';
import type {
  PayrollReportDefinition,
  PayrollRowContext,
} from './dto/payroll-report-definition.dto';
import {
  PAYROLL_REPORT_DEFINITIONS,
  UNAVAILABLE_PAYROLL_REPORTS,
  getPayrollReportDefinition,
  staticColumns,
} from './payroll-report.definitions';
import {
  PAYROLL_REPORT_MAX_PAGE_SIZE,
  availableColumns,
  bonusColumns,
  buildPayrollReportQuery,
  componentColumns,
  filtersForStorage,
  financialYearOf,
  isMonthly,
  normaliseCode,
  outputColumns,
  parsePayrollReportFilters,
  resolveColumnKeys,
  toFileRow,
  toJsonRow,
} from './payroll-report.query';

/**
 * Salary components the company uses: its own, and system ones enabled on
 * one of its pay groups, in pay group display order. `outside` = some pay
 * group pays it outside the salary structure.
 */
export const COMPONENTS_SQL = `
SELECT c.component_code, c.component_name, c.component_category, c.component_type,
  BOOL_OR(COALESCE(pgc.mark_outside_salary_structure OR pgc.pay_outside_regular_salary, FALSE)) AS outside
FROM payroll_salary_component c
LEFT JOIN payroll_pay_group_component pgc
  ON pgc.payroll_salary_component_id = c.payroll_salary_component_id
  AND pgc.organization_id = $1::uuid AND pgc.deleted_at IS NULL AND pgc.is_enabled
WHERE (c.organization_id = $1::uuid OR c.organization_id IS NULL)
  AND c.deleted_at IS NULL AND c.is_active
GROUP BY c.payroll_salary_component_id
HAVING c.organization_id = $1::uuid OR COUNT(pgc.payroll_pay_group_component_id) > 0
ORDER BY MIN(pgc.display_sequence) ASC NULLS LAST, c.component_name ASC`;

/** Per pay group, the components it pays outside the salary structure (Outside CTC). */
const OUTSIDE_COMPONENTS_SQL = `
SELECT pgc.payroll_pay_group_id::text AS pay_group_id, c.component_code, c.component_name
FROM payroll_pay_group_component pgc
JOIN payroll_salary_component c ON c.payroll_salary_component_id = pgc.payroll_salary_component_id
WHERE pgc.organization_id = $1::uuid AND pgc.deleted_at IS NULL AND pgc.is_enabled
  AND (pgc.mark_outside_salary_structure OR pgc.pay_outside_regular_salary)`;

const BONUS_TYPES_SQL = `
SELECT DISTINCT TRIM(b.bonus_type) AS bonus_type
FROM employee_bonus b
WHERE b.company_id = $1::uuid AND b.deleted_at IS NULL AND b.status = 'active'
  AND NULLIF(TRIM(b.bonus_type), '') IS NOT NULL
ORDER BY 1`;

/** Dropdown options of the company ($1): pay groups and the org dimensions. */
export const FILTER_OPTIONS_SQL = `
SELECT 'payGroups' AS kind, payroll_pay_group_id::text AS id, pay_group_name AS label,
  UPPER(country_code) AS country, UPPER(currency_code) AS currency, currency_name
  FROM payroll_pay_group WHERE organization_id = $1::uuid AND deleted_at IS NULL
UNION ALL
SELECT 'jobTitles', id::text, name, NULL, NULL, NULL
  FROM designations WHERE company_id = $1::uuid AND deleted_at IS NULL
UNION ALL
SELECT 'costCenters', id::text, name, NULL, NULL, NULL
  FROM cost_centers WHERE company_id = $1::uuid AND deleted_at IS NULL
UNION ALL
SELECT 'businessUnits', id::text, name, NULL, NULL, NULL
  FROM business_units WHERE company_id = $1::uuid AND deleted_at IS NULL
UNION ALL
SELECT 'departments', id::text, name, NULL, NULL, NULL
  FROM departments WHERE company_id = $1::uuid AND deleted_at IS NULL
UNION ALL
SELECT 'locations', id::text, COALESCE(NULLIF(TRIM(title), ''), NULLIF(TRIM(city), ''), '#' || id), NULL, NULL, NULL
  FROM hrms_address WHERE company_id = $1::uuid AND address_type = 'COMPANY' AND deleted_at IS NULL
ORDER BY 1, 3`;

/** Financial years with perks, for the Financial Year dropdown. */
const PERK_YEARS_SQL = `
SELECT DISTINCT to_char(effective_from, 'YYYY-MM-DD') AS day
FROM employee_perk
WHERE company_id = $1::uuid AND deleted_at IS NULL AND effective_from IS NOT NULL`;

const LABELS = {
  datePresets: {
    LAST_7_DAYS: 'Last 7 days',
    LAST_14_DAYS: 'Last 14 days',
    LAST_30_DAYS: 'Last 30 days',
    CUSTOM: 'Custom Range',
  },
  remunerationTypes: {
    ANNUAL: 'Annual',
    MONTHLY: 'Monthly',
    DAILY: 'Daily',
    HOURLY: 'Hourly',
    PIECE_UNITS: 'Piece/Units',
  },
  frequencies: { ANNUALLY: 'Annually', MONTHLY: 'Monthly' },
  employmentStatuses: { WORKING: 'Working', RELIEVED: 'Relieved' },
} as const;

const options = <T extends string>(values: T[], labels: Record<T, string>) =>
  values.map((id) => ({ id, label: labels[id] }));

const MONTHS = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];
const financialYearLabel = (fy: string) => `APR ${fy.slice(0, 4)} - ${MONTHS[2]} ${fy.slice(5)}`;

/** "IN" -> "India", "INR" -> "Indian Rupee" (falls back to the code). */
export function displayName(type: 'region' | 'currency', code: string): string {
  try {
    return new Intl.DisplayNames(['en'], { type }).of(code) ?? code;
  } catch {
    return code;
  }
}

/** Payroll reports; also the module's ReportProvider for the shared platform. */
@Injectable()
export class PayrollReportService implements ReportProvider, OnModuleInit {
  readonly module = REPORT_MODULE_PAYROLL;
  readonly basePath = 'reports/payroll';
  readonly permission = PAYROLL_REPORT_PERMISSION;
  private readonly logger = new Logger(PayrollReportService.name);

  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly registry?: ReportProviderRegistry,
  ) {}

  onModuleInit() {
    this.registry?.register(this);
  }

  /** Runnable reports only: views, downloads and schedules use these. */
  reports(): ReportTypeInfo[] {
    return [...PAYROLL_REPORT_DEFINITIONS.values()].map((definition) => ({
      type: definition.type,
      title: definition.title,
      description: definition.description,
      schedulable: definition.schedulable !== false,
      formats: [...definition.formats],
    }));
  }

  /** The report catalog shown on Payroll > Reports, with search and pagination. */
  catalog(dto: PayrollReportCatalogRequestDTO) {
    const search = dto.search?.trim().toLowerCase();
    const runnable: PayrollReportCatalogItemDTO[] = [...PAYROLL_REPORT_DEFINITIONS.values()].map(
      (definition) => ({
        type: definition.type,
        title: definition.title,
        description: definition.description,
        available: true,
        unavailable_reason: null,
        filters: [...definition.filters],
        required_filters: [...definition.requiredFilters],
        columns: staticColumns(definition)
          .filter((column) => !column.detailOf)
          .map((column) => column.label),
        formats: [...definition.formats],
        schedulable: definition.schedulable !== false,
      }),
    );
    const unavailable: PayrollReportCatalogItemDTO[] = [
      ...UNAVAILABLE_PAYROLL_REPORTS.values(),
    ].map((report) => ({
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
    }));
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
  assertAvailable(type: PayrollReportType): never | void {
    const report = UNAVAILABLE_PAYROLL_REPORTS.get(type);
    if (report)
      throw new NotImplementedException(`${report.title} is not available yet: ${report.reason}`);
  }

  /** Standard columns (no company components); see companyColumns for the full list. */
  columns(type: string): ReportColumnInfo[] {
    reportInfo(this, type);
    return availableColumns(getPayrollReportDefinition(type as PayrollReportType), {
      components: [],
      bonusTypes: [],
    }).map(({ key, label, kind, hidden }) => ({ key, label, kind, default_visible: !hidden }));
  }

  /** Every column for the company: standard ones plus its salary components and bonus types. */
  async companyColumns(type: string, requester: ReportRequester): Promise<ReportColumnInfo[]> {
    reportInfo(this, type);
    const definition = getPayrollReportDefinition(type as PayrollReportType);
    const ctx = await this.rowContext(definition, requester.company_id, false);
    return availableColumns(definition, ctx).map(({ key, label, kind, hidden }) => ({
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
    const definition = getPayrollReportDefinition(type as PayrollReportType);
    const dto = await validateFilterObject(PayrollReportFiltersDTO, filters);
    parsePayrollReportFilters(definition, dto);
    return { filters: filtersForStorage(dto), columns: resolveColumnKeys(definition, columns) };
  }

  async filterOptions(companyId: string): Promise<PayrollReportFilterOptionsDTO> {
    const [rows, perkDays] = await Promise.all([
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
          currency_name: string | null;
        }[]
      >,
      this.dataSource.query(PERK_YEARS_SQL, [companyId]) as Promise<{ day: string }[]>,
    ]);
    const result: PayrollReportFilterOptionsDTO = {
      countries: [],
      currencies: [],
      payGroups: [],
      datePresets: options(Object.values(PayrollDatePreset), LABELS.datePresets),
      financialYears: [],
      remunerationTypes: options(Object.values(PayrollRemunerationType), LABELS.remunerationTypes),
      frequencies: options(Object.values(PayrollAmountFrequency), LABELS.frequencies),
      employmentStatuses: options(
        Object.values(PayrollEmploymentStatus),
        LABELS.employmentStatuses,
      ),
      jobTitles: [],
      costCenters: [],
      businessUnits: [],
      departments: [],
      locations: [],
    };
    const countries = new Map<string, string>();
    const currencies = new Map<string, string>();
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
      if (row.currency)
        currencies.set(
          row.currency,
          row.currency_name?.trim() || displayName('currency', row.currency),
        );
    }
    result.countries = [...countries].map(([id, label]) => ({ id, label }));
    result.currencies = [...currencies].map(([id, label]) => ({ id, label }));
    const years = new Set([
      financialYearOf(todayIn(reportTimeZone())),
      ...perkDays.map(({ day }) => financialYearOf(day)),
    ]);
    result.financialYears = [...years]
      .sort()
      .reverse()
      .map((id) => ({ id, label: financialYearLabel(id) }));
    return result;
  }

  /** Runs a report and returns one page of rows. */
  async run(
    type: PayrollReportType,
    companyId: string,
    dto: PayrollReportRequestDTO,
  ): Promise<PayrollReportPage> {
    const definition = getPayrollReportDefinition(type);
    const parsed = parsePayrollReportFilters(definition, dto);
    const columns = dto.columns ? resolveColumnKeys(definition, dto.columns.split(',')) : undefined;
    const ctx = await this.rowContext(definition, companyId, isMonthly(parsed));
    const limit = Math.min(dto.limit, PAYROLL_REPORT_MAX_PAGE_SIZE);
    const offset = (dto.page - 1) * limit;
    const query = buildPayrollReportQuery(definition, companyId, parsed, { limit, offset });

    const startedAt = Date.now();
    const [rows, [{ total }]] = await Promise.all([
      this.dataSource.query(query.rows.sql, query.rows.params) as Promise<
        Record<string, unknown>[]
      >,
      this.dataSource.query(query.count.sql, query.count.params) as Promise<{ total: number }[]>,
    ]);
    this.logger.log(
      {
        event: 'payroll_report.run',
        report_type: type,
        company_id: companyId,
        page: dto.page,
        limit,
        rows: rows.length,
        total,
        filters: Object.keys(filtersForStorage(dto)),
        duration_ms: Date.now() - startedAt,
      },
      'Payroll report run',
    );

    return {
      list: rows.map((raw) => toJsonRow(definition, raw, columns, ctx)),
      total,
      page: dto.page,
      limit,
      pages: Math.max(1, Math.ceil(total / limit)),
    };
  }

  /**
   * Validates the filters and format now (so bad requests fail before a job
   * exists) and returns what the export runner needs to build the file later.
   * Component and bonus columns are the company's at this moment; date presets
   * are resolved when the rows are read, so a scheduled run covers the period
   * before its run date.
   */
  async exportRequest(
    type: string,
    requester: ReportRequester,
    format: ReportFormat,
    filters: Record<string, unknown>,
    columnKeys?: readonly string[],
  ): Promise<ReportExportRequest> {
    reportInfo(this, type);
    const definition = getPayrollReportDefinition(type as PayrollReportType);
    if (!definition.formats.includes(format))
      throw new BadRequestException(
        `${definition.title} can be downloaded as: ${definition.formats.join(', ')}.`,
      );
    const dto = await validateFilterObject(PayrollReportFiltersDTO, filters);
    const parsed = parsePayrollReportFilters(definition, dto);
    const chosen = resolveColumnKeys(definition, columnKeys);
    const ctx = await this.rowContext(definition, requester.company_id, isMonthly(parsed));
    const columns = outputColumns(definition, chosen, ctx).map((column) => column.key);
    return {
      module: this.module,
      report_type: type,
      report_title: definition.title,
      filename_base: definition.filenameBase,
      format,
      filters: filtersForStorage(dto),
      columns,
      rows: () => {
        const query = buildPayrollReportQuery(
          definition,
          requester.company_id,
          parsePayrollReportFilters(definition, dto),
        );
        return openRawQueryCursor(this.dataSource, query.rows.sql, query.rows.params, {
          mapRow: (raw) => toFileRow(definition, raw, columns, ctx),
        });
      },
    };
  }

  /** The company's components, bonus types and Outside CTC settings a report needs. */
  private async rowContext(
    definition: PayrollReportDefinition,
    companyId: string,
    monthly: boolean,
  ): Promise<PayrollRowContext> {
    const groups = new Set(
      definition.columns.flatMap((entry) => ('dynamic' in entry ? [entry.dynamic] : [])),
    );
    const needsComponents = [...groups].some((group) => group !== 'bonus_types');
    const needsOutside = staticColumns(definition).some((column) =>
      ['outside_total', 'inside_total', 'inside_outside_total'].includes(column.computed ?? ''),
    );
    const [components, bonusTypes, outside] = await Promise.all([
      needsComponents
        ? (this.dataSource.query(COMPONENTS_SQL, [companyId]) as Promise<
            Parameters<typeof componentColumns>[0]
          >)
        : Promise.resolve([]),
      groups.has('bonus_types')
        ? (this.dataSource.query(BONUS_TYPES_SQL, [companyId]) as Promise<{ bonus_type: string }[]>)
        : Promise.resolve([]),
      needsOutside
        ? (this.dataSource.query(OUTSIDE_COMPONENTS_SQL, [companyId]) as Promise<
            { pay_group_id: string; component_code: string; component_name: string }[]
          >)
        : Promise.resolve([]),
    ]);
    const outsideCodes = new Map<string, Set<string>>();
    for (const row of outside) {
      const codes = outsideCodes.get(row.pay_group_id) ?? new Set<string>();
      for (const code of [normaliseCode(row.component_code), normaliseCode(row.component_name)])
        if (code) codes.add(code);
      outsideCodes.set(row.pay_group_id, codes);
    }
    return {
      components: componentColumns(components),
      bonusTypes: bonusColumns(bonusTypes.map((row) => row.bonus_type)),
      outsideCodes,
      monthly,
    };
  }
}
