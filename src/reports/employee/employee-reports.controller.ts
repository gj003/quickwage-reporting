import {
  BadRequestException,
  Controller,
  ForbiddenException,
  Get,
  Logger,
  Query,
  Req,
  Res,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiForbiddenResponse,
  ApiOkResponse,
  ApiOperation,
  ApiProduces,
  ApiQuery,
  ApiTags,
} from '@nestjs/swagger';
import { InjectDataSource } from '@nestjs/typeorm';
import type { Response } from 'express';
import type { DataSource } from 'typeorm';
import { MODULE_NAME, UserStatus } from '../../common/enum/index.js';
import { RequirePermissions } from '../../auth/auth.decorators.js';
import type { AuthenticatedRequest } from '../../auth/hrms-auth.guard.js';
import { ReportService } from '../report.service.js';
import { openRawQueryCursor } from '../raw-query-cursor.js';
import {
  EMPLOYEE_MASTER_MAX_PREVIEW_ROWS,
  buildEmployeeMasterQuery,
  toLabelledRow,
  type EmployeeMasterFilters,
} from './employee-master.query.js';
import { hasAnyScope, resolveEmployeeReportScope } from './employee-report-scope.js';

/**
 * Until dedicated report permissions exist, employee reports reuse the
 * existing Core HR export permission (held by HR Manager and Admin roles).
 */
export const EMPLOYEE_REPORT_PERMISSION = {
  module: MODULE_NAME.CORE_HR,
  action: 'EXPORT',
} as const;

const FORMATS = ['json', 'xlsx', 'pdf'] as const;
type EmployeeReportFormat = (typeof FORMATS)[number];
const DEFAULT_STATUSES = [UserStatus.ACTIVE, UserStatus.PROBATION];
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

@ApiTags('employee reports')
@ApiBearerAuth()
@Controller('reports/employees')
@RequirePermissions(EMPLOYEE_REPORT_PERMISSION)
export class EmployeeReportsController {
  private readonly logger = new Logger(EmployeeReportsController.name);

  constructor(
    private readonly reports: ReportService,
    @InjectDataSource() private readonly dataSource: DataSource,
  ) {}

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
  @ApiQuery({ name: 'department_id', required: false, type: Number })
  @ApiQuery({ name: 'business_unit_id', required: false, type: Number })
  @ApiQuery({ name: 'legal_entity_id', required: false, type: String })
  @ApiQuery({ name: 'location_id', required: false, type: Number })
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

    const scope = resolveEmployeeReportScope(
      user,
      MODULE_NAME.CORE_HR,
      EMPLOYEE_REPORT_PERMISSION.action,
    );
    if (!hasAnyScope(scope))
      throw new ForbiddenException('You do not have permission to access this report.');

    const includeSensitive = true;
    const { sql, params } = buildEmployeeMasterQuery({
      companyId: user.company_id,
      viewerUserId: user.user_id,
      scope,
      filters,
      includeSensitive,
      limit: format === 'json' ? EMPLOYEE_MASTER_MAX_PREVIEW_ROWS : undefined,
    });
    const mapRow = toLabelledRow(includeSensitive);

    if (format === 'json') {
      const rows = (await this.dataSource.query(sql, params)).map(mapRow);
      res.json({
        rows,
        count: rows.length,
        truncated: rows.length === EMPLOYEE_MASTER_MAX_PREVIEW_ROWS,
      });
      return;
    }

    const date = new Date().toISOString().slice(0, 10);
    const options = {
      format,
      title: 'Employee Master Details',
      filename: `employee-master-${date}.${format}`,
    };
    const ac = new AbortController();
    req.on('close', () => ac.abort());
    // Opened before the headers, so a failing query is still a clean JSON error.
    const rows = await openRawQueryCursor(this.dataSource, sql, params, {
      mapRow,
      signal: ac.signal,
    });
    res.set(this.reports.headersFor(options));
    try {
      await this.reports.stream(rows, res, options);
    } catch (error) {
      // Headers are already sent: a JSON error can't follow, so cut the download.
      this.logger.error(`Employee master export failed: ${(error as Error).message}`);
      res.destroy(error as Error);
    }
  }
}

function parseFormat(value: string | undefined): EmployeeReportFormat {
  const format = (value ?? 'json').toLowerCase();
  if (!(FORMATS as readonly string[]).includes(format)) {
    throw new BadRequestException(`format must be one of: ${FORMATS.join(', ')}`);
  }
  return format as EmployeeReportFormat;
}

function parseId(name: string, value: string | undefined): number | undefined {
  if (value === undefined || value === '') return undefined;
  const id = Number(value);
  if (!Number.isInteger(id) || id <= 0)
    throw new BadRequestException(`${name} must be a positive integer`);
  return id;
}

export function parseFilters(query: Record<string, string | undefined>): EmployeeMasterFilters {
  const requested = (query.status || DEFAULT_STATUSES.join(','))
    .split(',')
    .map((s) => s.trim().toUpperCase())
    .filter(Boolean);
  const known = Object.values(UserStatus) as string[];
  const unknown = requested.filter((s) => s !== 'ALL' && !known.includes(s));
  if (unknown.length) {
    throw new BadRequestException(`status must be ALL or any of: ${known.join(', ')}`);
  }
  const legalEntityId = query.legal_entity_id || undefined;
  if (legalEntityId && !UUID.test(legalEntityId))
    throw new BadRequestException('legal_entity_id must be a UUID');

  return {
    statuses: requested.includes('ALL') ? undefined : requested,
    departmentId: parseId('department_id', query.department_id),
    businessUnitId: parseId('business_unit_id', query.business_unit_id),
    legalEntityId,
    locationId: parseId('location_id', query.location_id),
  };
}
