import {
  Controller,
  ForbiddenException,
  Get,
  Logger,
  Param,
  Query,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiForbiddenResponse,
  ApiOkResponse,
  ApiOperation,
  ApiParam,
  ApiProduces,
  ApiQuery,
  ApiTags,
} from '@nestjs/swagger';
import { InjectDataSource } from '@nestjs/typeorm';
import type { Response } from 'express';
import type { DataSource } from 'typeorm';
import { MODULE_NAME } from '../../common/enum/index.js';
import { RequirePermissions } from '../../auth/auth.decorators.js';
import { JwtAuthGuard } from '../../auth/jwt-auth.guard.js';
import { PermissionGuard, type AuthenticatedRequest } from '../../auth/permission.guard.js';
import { JWT_AUTH_NAME } from '../../config/swagger.config.js';
import { ReportService } from '../report.service.js';
import { openRawQueryCursor } from '../raw-query-cursor.js';
import {
  EMPLOYEE_MASTER_MAX_PREVIEW_ROWS,
  buildEmployeeMasterQuery,
  toLabelledRow,
} from './employee-master.query.js';
import { FORMATS, parseFilters, parseFormat } from './employee-report-params.js';
import {
  HEADCOUNT_GROUPS,
  buildHeadcountQuery,
  parseGroupBy,
  toHeadcountRows,
} from './employee-headcount.query.js';
import {
  REPORTING_MANAGERS_MAX_PREVIEW_ROWS,
  buildReportingManagersQuery,
  toManagerRow,
} from './employee-managers.query.js';
import {
  EMPLOYEE_INFO_MAX_PREVIEW_ROWS,
  EMPLOYEE_INFO_REPORTS,
  buildEmployeeInfoQuery,
  parseInfoReport,
  toInfoRow,
} from './employee-info.reports.js';
import { FILTER_OPTIONS_SQL, toFilterOptions } from './employee-filter-options.query.js';
import { hasAnyScope, resolveEmployeeReportScope } from './employee-report-scope.js';

/**
 * Until dedicated report permissions exist, employee reports reuse the
 * existing Core HR export permission (held by HR Manager and Admin roles).
 */
export const EMPLOYEE_REPORT_PERMISSION = {
  module: MODULE_NAME.CORE_HR,
  action: 'EXPORT',
} as const;

const MULTI_SELECT = 'Comma-separated ids from GET /reports/employees/filters, and/or unassigned.';

@ApiTags('reports >> employees')
@ApiBearerAuth(JWT_AUTH_NAME)
@Controller('reports/employees')
@UseGuards(JwtAuthGuard, PermissionGuard)
@RequirePermissions(EMPLOYEE_REPORT_PERMISSION)
export class EmployeeReportsController {
  private readonly logger = new Logger(EmployeeReportsController.name);

  constructor(
    private readonly reports: ReportService,
    @InjectDataSource() private readonly dataSource: DataSource,
  ) {}

  @Get('filters')
  @ApiOperation({
    summary: 'Report filter options',
    description:
      'Business units, departments, locations and legal entities for the report filter dropdowns. ' +
      'Pass the chosen ids (comma-separated, or unassigned) to any employee report.',
  })
  @ApiOkResponse({
    description: '{ businessUnits, departments, locations, legalEntities }: [{ id, label }]',
  })
  async filters(@Req() req: AuthenticatedRequest) {
    const user = req.user!;
    viewerScope(user);
    return toFilterOptions(await this.dataSource.query(FILTER_OPTIONS_SQL, [user.company_id]));
  }

  @Get('master')
  @ApiOperation({
    summary: 'Employee Master Details',
    description:
      'Employees in your company with job, org, contact and reporting-manager details. ' +
      'Needs the CORE_HR EXPORT permission (HR Manager and Admin roles).',
  })
  @ApiQuery({
    name: 'format',
    enum: FORMATS,
    required: false,
    description: 'json (preview, max 500 rows), xlsx or pdf. Default json.',
  })
  @ApiQuery({
    name: 'status',
    required: false,
    description: 'Comma-separated statuses, or ALL. Default ACTIVE,PROBATION.',
  })
  @ApiQuery({
    name: 'department_id',
    required: false,
    type: String,
    description: MULTI_SELECT,
    example: '2,unassigned',
  })
  @ApiQuery({
    name: 'business_unit_id',
    required: false,
    type: String,
    description: MULTI_SELECT,
    example: '2,unassigned',
  })
  @ApiQuery({
    name: 'legal_entity_id',
    required: false,
    type: String,
    description: MULTI_SELECT,
    example: 'unassigned',
  })
  @ApiQuery({
    name: 'location_id',
    required: false,
    type: String,
    description: MULTI_SELECT,
    example: '2,unassigned',
  })
  @ApiProduces(
    'application/json',
    'application/pdf',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  )
  @ApiOkResponse({ description: 'JSON preview rows, or a file download for xlsx/pdf.' })
  @ApiForbiddenResponse({ description: 'Missing a required report permission.' })
  async master(
    @Query() query: Record<string, string | undefined>,
    @Req() req: AuthenticatedRequest,
    @Res() res: Response,
  ) {
    const user = req.user!;
    const format = parseFormat(query.format);
    const filters = parseFilters(query);

    const scope = viewerScope(user);
    const includeSensitive = true;
    const { sql, params } = buildEmployeeMasterQuery({
      companyId: user.company_id,
      viewerUserId: user.user_id,
      scope,
      filters,
      includeSensitive,
      limit: format === 'json' ? EMPLOYEE_MASTER_MAX_PREVIEW_ROWS : undefined,
    });
    await this.sendStreamed(req, res, format, {
      sql,
      params,
      mapRow: toLabelledRow(includeSensitive),
      previewLimit: EMPLOYEE_MASTER_MAX_PREVIEW_ROWS,
      title: 'Employee Master Details',
      filenameBase: 'employee-master',
    });
  }

  @Get('headcount')
  @ApiOperation({
    summary: 'Headcount',
    description:
      'Employee counts grouped by a dimension, split by status and gender, with a total row. ' +
      'Needs the CORE_HR EXPORT permission (HR Manager and Admin roles).',
  })
  @ApiQuery({
    name: 'group_by',
    enum: Object.keys(HEADCOUNT_GROUPS),
    required: false,
    description: 'Dimension to group by. Default department.',
  })
  @ApiQuery({
    name: 'format',
    enum: FORMATS,
    required: false,
    description: 'json, xlsx or pdf. Default json.',
  })
  @ApiQuery({
    name: 'status',
    required: false,
    description: 'Comma-separated statuses, or ALL. Default ACTIVE,PROBATION.',
  })
  @ApiQuery({
    name: 'department_id',
    required: false,
    type: String,
    description: MULTI_SELECT,
    example: '2,unassigned',
  })
  @ApiQuery({
    name: 'business_unit_id',
    required: false,
    type: String,
    description: MULTI_SELECT,
    example: '2,unassigned',
  })
  @ApiQuery({
    name: 'legal_entity_id',
    required: false,
    type: String,
    description: MULTI_SELECT,
    example: 'unassigned',
  })
  @ApiQuery({
    name: 'location_id',
    required: false,
    type: String,
    description: MULTI_SELECT,
    example: '2,unassigned',
  })
  @ApiProduces(
    'application/json',
    'application/pdf',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  )
  @ApiOkResponse({ description: 'JSON rows, or a file download for xlsx/pdf.' })
  @ApiForbiddenResponse({ description: 'Missing a required report permission.' })
  async headcount(
    @Query() query: Record<string, string | undefined>,
    @Req() req: AuthenticatedRequest,
    @Res() res: Response,
  ) {
    const user = req.user!;
    const format = parseFormat(query.format);
    const groupBy = parseGroupBy(query.group_by);
    const filters = parseFilters(query);

    const { sql, params } = buildHeadcountQuery({
      companyId: user.company_id,
      viewerUserId: user.user_id,
      scope: viewerScope(user),
      filters,
      groupBy,
    });
    // One row per group, so a plain query is fine here (no cursor needed).
    const rows = toHeadcountRows(groupBy, await this.dataSource.query(sql, params));

    await this.sendRows(
      res,
      format,
      rows,
      `Headcount by ${HEADCOUNT_GROUPS[groupBy].label}`,
      `headcount-${groupBy.replace('_', '-')}`,
    );
  }

  @Get('managers')
  @ApiOperation({
    summary: 'Reporting Managers',
    description:
      "Each employee with their reporting manager and L2 manager (the reporting manager's manager). " +
      'Needs the CORE_HR EXPORT permission (HR Manager and Admin roles).',
  })
  @ApiQuery({
    name: 'format',
    enum: FORMATS,
    required: false,
    description: 'json (preview, max 500 rows), xlsx or pdf. Default json.',
  })
  @ApiQuery({
    name: 'status',
    required: false,
    description: 'Comma-separated statuses, or ALL. Default ACTIVE,PROBATION.',
  })
  @ApiQuery({
    name: 'department_id',
    required: false,
    type: String,
    description: MULTI_SELECT,
    example: '2,unassigned',
  })
  @ApiQuery({
    name: 'business_unit_id',
    required: false,
    type: String,
    description: MULTI_SELECT,
    example: '2,unassigned',
  })
  @ApiQuery({
    name: 'legal_entity_id',
    required: false,
    type: String,
    description: MULTI_SELECT,
    example: 'unassigned',
  })
  @ApiQuery({
    name: 'location_id',
    required: false,
    type: String,
    description: MULTI_SELECT,
    example: '2,unassigned',
  })
  @ApiProduces(
    'application/json',
    'application/pdf',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  )
  @ApiOkResponse({ description: 'JSON rows, or a file download for xlsx/pdf.' })
  @ApiForbiddenResponse({ description: 'Missing a required report permission.' })
  async managers(
    @Query() query: Record<string, string | undefined>,
    @Req() req: AuthenticatedRequest,
    @Res() res: Response,
  ) {
    const user = req.user!;
    const format = parseFormat(query.format);
    const filters = parseFilters(query);
    const { sql, params } = buildReportingManagersQuery({
      companyId: user.company_id,
      viewerUserId: user.user_id,
      scope: viewerScope(user),
      filters,
      limit: format === 'json' ? REPORTING_MANAGERS_MAX_PREVIEW_ROWS : undefined,
    });
    await this.sendStreamed(req, res, format, {
      sql,
      params,
      mapRow: toManagerRow,
      previewLimit: REPORTING_MANAGERS_MAX_PREVIEW_ROWS,
      title: 'Reporting Managers',
      filenameBase: 'reporting-managers',
    });
  }

  @Get('info/:report')
  @ApiOperation({
    summary: 'Employee Info reports',
    description:
      'Keka Employee Info lists, one per report key: ' +
      Object.entries(EMPLOYEE_INFO_REPORTS)
        .map(([key, r]) => `${key} (${r.title})`)
        .join(', ') +
      '. Needs the CORE_HR EXPORT permission (HR Manager and Admin roles).',
  })
  @ApiParam({ name: 'report', enum: Object.keys(EMPLOYEE_INFO_REPORTS) })
  @ApiQuery({
    name: 'format',
    enum: FORMATS,
    required: false,
    description: 'json (preview, max 500 rows), xlsx or pdf. Default json.',
  })
  @ApiQuery({
    name: 'status',
    required: false,
    description: 'Comma-separated statuses, or ALL. Default ACTIVE,PROBATION.',
  })
  @ApiQuery({
    name: 'department_id',
    required: false,
    type: String,
    description: MULTI_SELECT,
    example: '2,unassigned',
  })
  @ApiQuery({
    name: 'business_unit_id',
    required: false,
    type: String,
    description: MULTI_SELECT,
    example: '2,unassigned',
  })
  @ApiQuery({
    name: 'legal_entity_id',
    required: false,
    type: String,
    description: MULTI_SELECT,
    example: 'unassigned',
  })
  @ApiQuery({
    name: 'location_id',
    required: false,
    type: String,
    description: MULTI_SELECT,
    example: '2,unassigned',
  })
  @ApiQuery({
    name: 'document_type_id',
    required: false,
    type: Number,
    description: 'documents report only: one document type.',
  })
  @ApiProduces(
    'application/json',
    'application/pdf',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  )
  @ApiOkResponse({ description: 'JSON rows, or a file download for xlsx/pdf.' })
  @ApiForbiddenResponse({ description: 'Missing a required report permission.' })
  async info(
    @Param('report') reportParam: string,
    @Query() query: Record<string, string | undefined>,
    @Req() req: AuthenticatedRequest,
    @Res() res: Response,
  ) {
    const user = req.user!;
    const report = parseInfoReport(reportParam);
    const format = parseFormat(query.format);
    const filters = parseFilters(query);
    const { sql, params } = buildEmployeeInfoQuery({
      companyId: user.company_id,
      viewerUserId: user.user_id,
      scope: viewerScope(user),
      filters,
      report,
      query,
      limit: format === 'json' ? EMPLOYEE_INFO_MAX_PREVIEW_ROWS : undefined,
    });
    await this.sendStreamed(req, res, format, {
      sql,
      params,
      mapRow: toInfoRow(report),
      previewLimit: EMPLOYEE_INFO_MAX_PREVIEW_ROWS,
      title: EMPLOYEE_INFO_REPORTS[report].title,
      filenameBase: `employee-${report}`,
    });
  }

  /**
   * Per-employee reports: a capped JSON preview, or every row streamed from a
   * Postgres cursor into the file (constant memory).
   */
  private async sendStreamed(
    req: AuthenticatedRequest,
    res: Response,
    format: ReturnType<typeof parseFormat>,
    report: {
      sql: string;
      params: unknown[];
      mapRow: (raw: Record<string, unknown>) => Record<string, unknown>;
      previewLimit: number;
      title: string;
      filenameBase: string;
    },
  ): Promise<void> {
    if (format === 'json') {
      const rows = (await this.dataSource.query(report.sql, report.params)).map(report.mapRow);
      res.json({ rows, count: rows.length, truncated: rows.length === report.previewLimit });
      return;
    }
    const date = new Date().toISOString().slice(0, 10);
    const options = {
      format,
      title: report.title,
      filename: `${report.filenameBase}-${date}.${format}`,
    };
    const ac = new AbortController();
    req.on('close', () => ac.abort());
    // Opened before the headers, so a failing query is still a clean JSON error.
    const rows = await openRawQueryCursor(this.dataSource, report.sql, report.params, {
      mapRow: report.mapRow,
      signal: ac.signal,
    });
    res.set(this.reports.headersFor(options));
    try {
      await this.reports.stream(rows, res, options);
    } catch (error) {
      // Headers are already sent: a JSON error can't follow, so cut the download.
      this.logger.error(`${report.title} export failed: ${(error as Error).message}`);
      res.destroy(error as Error);
    }
  }

  /** Sends small, fully loaded report rows as JSON or a file download. */
  private async sendRows(
    res: Response,
    format: ReturnType<typeof parseFormat>,
    rows: Record<string, unknown>[],
    title: string,
    filenameBase: string,
  ): Promise<void> {
    if (format === 'json') {
      res.json({ rows, count: rows.length });
      return;
    }
    const date = new Date().toISOString().slice(0, 10);
    const options = { format, title, filename: `${filenameBase}-${date}.${format}` };
    res.set(this.reports.headersFor(options));
    try {
      await this.reports.stream(rows, res, options);
    } catch (error) {
      // Headers are already sent: a JSON error can't follow, so cut the download.
      this.logger.error(`${title} export failed: ${(error as Error).message}`);
      res.destroy(error as Error);
    }
  }
}

/** Which employees the viewer may see, from the role that grants the report permission. */
function viewerScope(user: NonNullable<AuthenticatedRequest['user']>) {
  const scope = resolveEmployeeReportScope(
    user,
    MODULE_NAME.CORE_HR,
    EMPLOYEE_REPORT_PERMISSION.action,
  );
  if (!hasAnyScope(scope))
    throw new ForbiddenException('You do not have permission to access this report.');
  return scope;
}
