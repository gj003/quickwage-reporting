import { BadRequestException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import type { OnModuleInit } from '@nestjs/common';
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
  type PayrollReportCatalogRequestDTO,
} from '../payroll/dto/payroll-report.dto';
import { financialYearOf } from '../payroll/payroll-report.query';
import { FILTER_OPTIONS_SQL } from '../payroll/payroll-report.service';
import { PayrollMonth } from '../payroll-run/dto/payroll-run-report.dto';
import { periodLabel } from '../payroll-run/payroll-run-report.definitions';
import { PAYROLL_MONTHS_SQL } from '../payroll-run/payroll-run-report.service';
import {
  COMPONENT_CLAIM_REPORT_PERMISSION,
  ComponentClaimReportFiltersDTO,
  ComponentClaimReportType,
  REPORT_MODULE_COMPONENT_CLAIM,
  type ComponentClaimCatalogItemDTO,
  type ComponentClaimFilterOptionsDTO,
  type ComponentClaimReportPage,
  type ComponentClaimReportRequestDTO,
} from './dto/component-claim-report.dto';
import {
  COMPONENT_CLAIM_DEFINITIONS,
  COMPONENT_CLAIM_MAX_PAGE_SIZE,
  buildClaimQuery,
  claimFiltersForStorage,
  claimRowValues,
  getComponentClaimDefinition,
  outputClaimColumns,
  parseClaimFilters,
  resolveClaimColumnKeys,
  toClaimFileRow,
  toClaimJsonRow,
  visibleColumns,
} from './component-claim-report.query';

/**
 * Reimbursable components of the company ($1): the ones claims are allowed
 * for (as on HRMS's claims screen), plus any that already have claims.
 * `$2` (optional) narrows to one component.
 */
const COMPONENTS_SQL = `
SELECT sc.payroll_salary_component_id::text AS id, sc.component_code AS code,
  sc.component_name AS name, (sc.is_active AND sc.status = 'active') AS active
FROM payroll_salary_component sc
WHERE sc.organization_id = $1::uuid AND sc.deleted_at IS NULL
  AND ($2::uuid IS NULL OR sc.payroll_salary_component_id = $2::uuid)
  AND (sc.allow_employee_level_override = true OR EXISTS (
    SELECT 1 FROM payroll_salary_component_claim cl
    WHERE cl.organization_id = $1::uuid AND cl.deleted_at IS NULL
      AND cl.payroll_salary_component_id = sc.payroll_salary_component_id))
ORDER BY sc.component_name, sc.component_code`;

interface ClaimComponent {
  id: string;
  code: string;
  name: string;
  active: boolean;
}

const MONTHS = Object.values(PayrollMonth);
const financialYearLabel = (fy: string) => `APR ${fy.slice(0, 4)} - MAR ${fy.slice(5)}`;
const XLSX: ReportFormat[] = ['xlsx'];
const slug = (value: string) =>
  value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '') || 'component-claim-report';

/** Component claim reports; also the module's ReportProvider for the shared platform. */
@Injectable()
export class ComponentClaimReportService implements ReportProvider, OnModuleInit {
  readonly module = REPORT_MODULE_COMPONENT_CLAIM;
  readonly basePath = 'reports/component-claims';
  readonly permission = COMPONENT_CLAIM_REPORT_PERMISSION;
  private readonly logger = new Logger(ComponentClaimReportService.name);

  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly registry?: ReportProviderRegistry,
  ) {}

  onModuleInit() {
    this.registry?.register(this);
  }

  /** The two report types (the component is a filter): views, downloads and schedules. */
  reports(): ReportTypeInfo[] {
    return [...COMPONENT_CLAIM_DEFINITIONS.values()].map((definition) => ({
      type: definition.type,
      title: definition.title,
      description: definition.description,
      schedulable: true,
      formats: [...XLSX],
    }));
  }

  /** Keka's cards: "Annual <component> Claim Report" and "<component>" per component. */
  async catalog(companyId: string, dto: PayrollReportCatalogRequestDTO) {
    const components = await this.claimComponents(companyId);
    const search = dto.search?.trim().toLowerCase();
    const items: ComponentClaimCatalogItemDTO[] = [];
    for (const definition of COMPONENT_CLAIM_DEFINITIONS.values())
      for (const component of components)
        items.push({
          type: definition.type,
          component_id: component.id,
          component_code: component.code,
          component_name: component.name,
          title: definition.titleFor(component.name),
          description: definition.description,
          subtitle: definition.subtitleFor(component.name),
          filters: [...definition.filters],
          required_filters: [...definition.requiredFilters],
          columns: visibleColumns(definition).map((column) => column.label),
          formats: [...XLSX],
          schedulable: true,
          active: component.active,
        });
    const list = items.filter(
      (item) =>
        !search ||
        item.title.toLowerCase().includes(search) ||
        item.description.toLowerCase().includes(search),
    );
    return {
      list: list.slice(dto.skip, dto.skip + dto.limit),
      total: list.length,
      page: dto.page,
      limit: dto.limit,
      pages: Math.max(1, Math.ceil(list.length / dto.limit)),
    };
  }

  columns(type: string): ReportColumnInfo[] {
    reportInfo(this, type);
    return visibleColumns(getComponentClaimDefinition(type as ComponentClaimReportType)).map(
      ({ key, label, kind }) => ({ key, label, kind, default_visible: true }),
    );
  }

  async validateSelection(
    type: string,
    filters: Record<string, unknown>,
    columns?: readonly string[],
  ): Promise<ReportSelection> {
    reportInfo(this, type);
    const definition = getComponentClaimDefinition(type as ComponentClaimReportType);
    const dto = await validateFilterObject(ComponentClaimReportFiltersDTO, filters);
    parseClaimFilters(definition, dto);
    return {
      filters: claimFiltersForStorage(dto),
      columns: resolveClaimColumnKeys(definition, columns),
    };
  }

  async filterOptions(companyId: string): Promise<ComponentClaimFilterOptionsDTO> {
    const [rows, months, components] = await Promise.all([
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
      this.claimComponents(companyId),
    ]);
    const result: ComponentClaimFilterOptionsDTO = {
      components: components.map(({ id, code, name, active }) => ({
        id,
        label: name,
        code,
        active,
      })),
      payGroups: [],
      payrollMonths: months.map((row) => ({
        pay_group_id: row.pay_group_id,
        year: String(row.year),
        month: MONTHS[Number(row.month) - 1],
        label: periodLabel({ year: Number(row.year), month: Number(row.month) }),
      })),
      financialYears: [],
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
    for (const row of rows) {
      if (row.kind === 'payGroups')
        result.payGroups.push({
          id: row.id,
          label: row.label,
          country: row.country,
          currency: row.currency,
        });
      else result[row.kind].push({ id: row.id, label: row.label });
    }
    const years = new Map<string, Set<string>>();
    for (const row of months) {
      const fy = financialYearOf(`${row.year}-${String(row.month).padStart(2, '0')}-01`);
      if (!years.has(fy)) years.set(fy, new Set());
      years.get(fy)!.add(row.pay_group_id);
    }
    if (!years.size) years.set(financialYearOf(todayIn(reportTimeZone())), new Set());
    result.financialYears = [...years.keys()]
      .sort()
      .reverse()
      .map((id) => ({ id, label: financialYearLabel(id), pay_group_ids: [...years.get(id)!] }));
    return result;
  }

  /** Runs a report and returns one page of rows with the dialog title for the component. */
  async run(
    type: ComponentClaimReportType,
    companyId: string,
    dto: ComponentClaimReportRequestDTO,
  ): Promise<ComponentClaimReportPage> {
    const definition = getComponentClaimDefinition(type);
    const parsed = parseClaimFilters(definition, dto);
    const component = await this.component(companyId, parsed.component_id);
    const chosen = dto.columns
      ? resolveClaimColumnKeys(definition, dto.columns.split(','))
      : undefined;
    const columns = outputClaimColumns(definition, chosen);
    const limit = Math.min(dto.limit, COMPONENT_CLAIM_MAX_PAGE_SIZE);
    const offset = (dto.page - 1) * limit;
    const startedAt = Date.now();
    const query = buildClaimQuery(definition, companyId, parsed, { limit, offset });
    const [raws, [count]] = await Promise.all([
      this.dataSource.query(query.rows.sql, query.rows.params) as Promise<
        Record<string, unknown>[]
      >,
      this.dataSource.query(query.count.sql, query.count.params) as Promise<{ total: number }[]>,
    ]);
    const list = raws.map((raw) =>
      toClaimJsonRow(definition, claimRowValues(definition, raw), columns),
    );
    this.logger.log(
      {
        event: 'component_claim_report.run',
        report_type: type,
        company_id: companyId,
        page: dto.page,
        limit,
        rows: list.length,
        total: count.total,
        filters: Object.keys(claimFiltersForStorage(dto)),
        duration_ms: Date.now() - startedAt,
      },
      'Component claim report run',
    );
    return {
      list,
      total: count.total,
      page: dto.page,
      limit,
      pages: Math.max(1, Math.ceil(count.total / limit)),
      title: definition.titleFor(component.name),
      component: { id: component.id, code: component.code, name: component.name },
      columns: columns.map(({ key, label }) => ({ key, label })),
    };
  }

  /**
   * Validates now (so bad requests fail before a job exists) and returns what
   * the export runner needs; the file is titled for the component.
   */
  async exportRequest(
    type: string,
    requester: ReportRequester,
    format: ReportFormat,
    filters: Record<string, unknown>,
    columnKeys?: readonly string[],
  ): Promise<ReportExportRequest> {
    reportInfo(this, type);
    const definition = getComponentClaimDefinition(type as ComponentClaimReportType);
    if (!XLSX.includes(format))
      throw new BadRequestException(`${definition.title} can be downloaded as: xlsx.`);
    const dto = await validateFilterObject(ComponentClaimReportFiltersDTO, filters);
    const parsed = parseClaimFilters(definition, dto);
    const component = await this.component(requester.company_id, parsed.component_id);
    const columns = outputClaimColumns(definition, resolveClaimColumnKeys(definition, columnKeys));
    const title = definition.titleFor(component.name);
    return {
      module: this.module,
      report_type: type,
      report_title: title,
      filename_base: slug(title),
      format,
      filters: claimFiltersForStorage(dto),
      columns: columns.map((column) => column.key),
      rows: async () => {
        const query = buildClaimQuery(definition, requester.company_id, parsed);
        return openRawQueryCursor(this.dataSource, query.rows.sql, query.rows.params, {
          mapRow: (raw) => toClaimFileRow(claimRowValues(definition, raw), columns),
        });
      },
    };
  }

  private async claimComponents(companyId: string, id?: string): Promise<ClaimComponent[]> {
    const rows = (await this.dataSource.query(COMPONENTS_SQL, [companyId, id ?? null])) as {
      id: string;
      code: string;
      name: string;
      active: boolean;
    }[];
    return rows.map((row) => ({ ...row, active: row.active === true }));
  }

  /** The company's reimbursable component, or 404. */
  private async component(companyId: string, id: string): Promise<ClaimComponent> {
    const [component] = await this.claimComponents(companyId, id);
    if (!component)
      throw new NotFoundException(
        'Reimbursable component not found. See `components` in GET /reports/component-claims/filters.',
      );
    return component;
  }
}
