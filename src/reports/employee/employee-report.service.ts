import { BadRequestException, Injectable, type OnModuleInit } from '@nestjs/common';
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
  columnKey,
  reportInfo,
  resolveColumns,
} from '../platform/report-provider.registry';
import { EMPLOYEE_MASTER_COLUMNS, buildEmployeeMasterQuery } from './employee-master.query.js';
import {
  REPORTING_MANAGER_COLUMNS,
  buildReportingManagersQuery,
} from './employee-managers.query.js';
import {
  EMPLOYEE_INFO_REPORTS,
  buildEmployeeInfoQuery,
  type EmployeeInfoReportKey,
} from './employee-info.reports.js';
import {
  HEADCOUNT_COUNT_LABELS,
  HEADCOUNT_GROUPS,
  buildHeadcountQuery,
  toHeadcountRows,
  type HeadcountGroup,
} from './employee-headcount.query.js';
import {
  EmployeeCustomReportExportService,
  customReportId,
} from './custom/employee-custom-report-export.service.js';
import { parseFilters } from './employee-report-params.js';
import type { EmployeeQueryContext } from './employee-query-base.js';
import {
  EMPLOYEE_REPORT_PERMISSION,
  viewerScope,
  type ScopeUser,
} from './employee-report-scope.js';

export const REPORT_MODULE_EMPLOYEES = 'EMPLOYEES';

/** Filters a stored export, view or schedule may carry: the same query params as the report endpoints. */
const FILTER_KEYS = [
  'status',
  'department_id',
  'business_unit_id',
  'legal_entity_id',
  'location_id',
  'document_type_id',
] as const;

type Query = Record<string, string | undefined>;
type Row = Record<string, unknown>;

interface EmployeeReportSpec {
  type: string;
  title: string;
  description: string;
  filenameBase: string;
  /** Column headers, in default order (rows are keyed by them). */
  labels: readonly string[];
  /** Every row, labelled. */
  rows(
    dataSource: DataSource,
    context: EmployeeQueryContext,
    query: Query,
  ): Promise<AsyncIterable<Row>>;
}

/** Streams a per-employee query from a Postgres cursor; `mapRow` labels `c0..cN`. */
const streamed =
  (
    build: (context: EmployeeQueryContext, query: Query) => { sql: string; params: unknown[] },
    labels: readonly string[],
  ): EmployeeReportSpec['rows'] =>
  (dataSource, context, query) => {
    const { sql, params } = build(context, query);
    return openRawQueryCursor(dataSource, sql, params, {
      mapRow: (raw: Row) =>
        Object.fromEntries(labels.map((label, i) => [label, raw[`c${i}`] ?? ''])),
    });
  };

const MASTER_LABELS = EMPLOYEE_MASTER_COLUMNS.map((c) => c.label);
const MANAGER_LABELS = REPORTING_MANAGER_COLUMNS.map((c) => c.label);

/** Every employee report the platform can export, schedule or save a view of. */
export const EMPLOYEE_REPORT_SPECS: readonly EmployeeReportSpec[] = [
  {
    type: 'master',
    title: 'Employee Master Details',
    description: 'Employees with job, organization, contact and reporting-manager details.',
    filenameBase: 'employee-master',
    labels: MASTER_LABELS,
    // The master query selects every column (sensitive ones included) as c0..cN.
    rows: streamed(
      (context) => buildEmployeeMasterQuery({ ...context, includeSensitive: true }),
      MASTER_LABELS,
    ),
  },
  {
    type: 'managers',
    title: 'Reporting Managers',
    description: 'Each employee with their reporting manager and L2 manager.',
    filenameBase: 'reporting-managers',
    labels: MANAGER_LABELS,
    rows: streamed((context) => buildReportingManagersQuery(context), MANAGER_LABELS),
  },
  ...(Object.keys(EMPLOYEE_INFO_REPORTS) as EmployeeInfoReportKey[]).map((report) => {
    const labels = EMPLOYEE_INFO_REPORTS[report].columns.map((c) => c.label);
    return {
      type: report,
      title: EMPLOYEE_INFO_REPORTS[report].title,
      description: EMPLOYEE_INFO_REPORTS[report].description,
      filenameBase: `employee-${report}`,
      labels,
      rows: streamed(
        (context, query) => buildEmployeeInfoQuery({ ...context, report, query }),
        labels,
      ),
    };
  }),
  ...(Object.keys(HEADCOUNT_GROUPS) as HeadcountGroup[]).map((groupBy) => {
    const label = HEADCOUNT_GROUPS[groupBy].label;
    const slug = groupBy.replace('_', '-');
    return {
      type: `headcount-by-${slug}`,
      title: `Headcount by ${label}`,
      description: `How many people are in each ${label.toLowerCase()}, split by status and gender, with a total row.`,
      filenameBase: `headcount-${slug}`,
      labels: [label, ...HEADCOUNT_COUNT_LABELS],
      // One row per group: load it at once.
      rows: async (dataSource: DataSource, context: EmployeeQueryContext) => {
        const { sql, params } = buildHeadcountQuery({ ...context, groupBy });
        const rows = toHeadcountRows(groupBy, await dataSource.query(sql, params));
        return (async function* () {
          yield* rows;
        })();
      },
    };
  }),
];

const SPECS = new Map(EMPLOYEE_REPORT_SPECS.map((spec) => [spec.type, spec]));

/**
 * Employee reports as a ReportProvider: background downloads, saved views and
 * schedules come from the shared report platform under /reports/employees.
 */
@Injectable()
export class EmployeeReportService implements ReportProvider, OnModuleInit {
  readonly module = REPORT_MODULE_EMPLOYEES;
  readonly basePath = 'reports/employees';
  readonly permission = EMPLOYEE_REPORT_PERMISSION;

  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly registry?: ReportProviderRegistry,
    private readonly custom?: EmployeeCustomReportExportService,
  ) {}

  onModuleInit() {
    this.registry?.register(this);
  }

  reports(): ReportTypeInfo[] {
    return EMPLOYEE_REPORT_SPECS.map((spec) => ({
      type: spec.type,
      title: spec.title,
      description: spec.description,
      schedulable: true,
      formats: ['xlsx', 'pdf'],
    }));
  }

  /** Also finds custom reports the requester may open. */
  async reportFor(type: string, requester: ReportRequester): Promise<ReportTypeInfo> {
    const id = customReportId(type);
    return id && this.custom ? this.custom.info(requester, id) : reportInfo(this, type);
  }

  columns(type: string): ReportColumnInfo[] {
    return this.spec(type).labels.map((label) => ({ key: columnKey(label), label, kind: 'text' }));
  }

  async companyColumns(type: string, requester: ReportRequester): Promise<ReportColumnInfo[]> {
    const id = customReportId(type);
    return id && this.custom ? this.custom.columns(requester, id) : this.columns(type);
  }

  async validateSelection(
    type: string,
    filters: Record<string, unknown>,
    columns?: readonly string[],
    requester?: ReportRequester,
  ): Promise<ReportSelection> {
    const id = customReportId(type);
    if (id && this.custom && requester)
      return this.custom.validateSelection(requester, id, filters, columns);
    const spec = this.spec(type);
    const query = toQuery(filters);
    parseFilters(query);
    // Builds the query once so report-specific params (document_type_id) are checked too.
    if (spec.type in EMPLOYEE_INFO_REPORTS)
      buildEmployeeInfoQuery({
        ...emptyContext(),
        report: spec.type as EmployeeInfoReportKey,
        query,
      });
    const chosen = columns?.length ? resolveColumns(spec.title, this.columns(type), columns) : [];
    return { filters: query, columns: chosen.map((column) => column.key) };
  }

  async exportRequest(
    type: string,
    requester: ReportRequester,
    format: ReportFormat,
    filters: Record<string, unknown>,
    columnKeys?: readonly string[],
  ): Promise<ReportExportRequest> {
    const id = customReportId(type);
    if (id && this.custom)
      return {
        ...(await this.custom.exportRequest(requester, id, format, filters, columnKeys)),
        module: this.module,
      };
    const spec = this.spec(type);
    if (format !== 'xlsx' && format !== 'pdf')
      throw new BadRequestException(`${spec.title} can be downloaded as: xlsx, pdf.`);
    const query = toQuery(filters);
    const context: EmployeeQueryContext = {
      companyId: requester.company_id,
      viewerUserId: requester.user_id,
      // The requester's (or schedule owner's) roles decide whose rows they see.
      scope: viewerScope((requester.user ?? {}) as ScopeUser),
      filters: parseFilters(query),
    };
    const chosen = resolveColumns(spec.title, this.columns(type), columnKeys);
    const labels = chosen.map((column) => column.label);
    const pick = (row: Row): Row =>
      Object.fromEntries(labels.map((label) => [label, row[label] ?? '']));
    return {
      module: this.module,
      report_type: type,
      report_title: spec.title,
      filename_base: spec.filenameBase,
      format,
      filters: query,
      columns: chosen.map((column) => column.key),
      rows: async () => mapRows(await spec.rows(this.dataSource, context, query), pick),
    };
  }

  private spec(type: string): EmployeeReportSpec {
    reportInfo(this, type);
    return SPECS.get(type)!;
  }
}

/** A stored filter object as the report endpoints' query string; rejects unknown keys. */
export function toQuery(filters: Record<string, unknown>): Query {
  const unknown = Object.keys(filters).filter(
    (key) => !(FILTER_KEYS as readonly string[]).includes(key),
  );
  if (unknown.length)
    throw new BadRequestException(
      `Unknown filter(s): ${unknown.join(', ')}. Allowed: ${FILTER_KEYS.join(', ')}`,
    );
  const query: Query = {};
  for (const key of FILTER_KEYS) {
    const value = filters[key];
    if (value === undefined || value === null || value === '') continue;
    if (Array.isArray(value)) query[key] = value.map(String).join(',');
    else if (typeof value === 'string' || typeof value === 'number') query[key] = String(value);
    else throw new BadRequestException(`${key} must be a string or a list`);
  }
  return query;
}

const emptyContext = (): EmployeeQueryContext => ({
  companyId: '00000000-0000-0000-0000-000000000000',
  viewerUserId: '00000000-0000-0000-0000-000000000000',
  scope: {
    companyWide: true,
    reportingTree: false,
    headedDepartments: false,
    headedBusinessUnits: false,
  },
  filters: {},
});

async function* mapRows(rows: AsyncIterable<Row>, map: (row: Row) => Row): AsyncIterable<Row> {
  for await (const row of rows) yield map(row);
}
