import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  Req,
  Res,
  UseGuards,
  UsePipes,
  ValidationPipe,
} from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiBearerAuth,
  ApiConflictResponse,
  ApiCreatedResponse,
  ApiForbiddenResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiProduces,
  ApiTags,
} from '@nestjs/swagger';
import type { Response } from 'express';
import { RequirePermissions } from '../../../auth/auth.decorators.js';
import { JwtAuthGuard } from '../../../auth/jwt-auth.guard.js';
import { PermissionGuard, type AuthenticatedRequest } from '../../../auth/permission.guard.js';
import { JWT_AUTH_NAME } from '../../../config/swagger.config.js';
import type { ReportRequester } from '../../platform/dto/report-platform.dto';
import { EMPLOYEE_REPORT_PERMISSION } from '../employee-report-scope.js';
import {
  CreateEmployeeCustomReportDTO,
  CustomReportFieldValuesRequestDTO,
  CustomReportFieldValuesResponseDTO,
  DownloadEmployeeCustomReportDTO,
  EmployeeCustomReportCreatedResponseDTO,
  EmployeeCustomReportDeletedResponseDTO,
  EmployeeCustomReportFieldsResponseDTO,
  EmployeeCustomReportListRequestDTO,
  EmployeeCustomReportListResponseDTO,
  EmployeeCustomReportResponseDTO,
  EmployeeCustomReportRowsResponseDTO,
  PreviewEmployeeCustomReportDTO,
  RunEmployeeCustomReportDTO,
  UpdateEmployeeCustomReportDTO,
} from './dto/employee-custom-report.dto.js';
import { REPORT_MIME } from '../../report.types';
import { EmployeeCustomReportExportService } from './employee-custom-report-export.service.js';
import { EmployeeCustomReportService } from './employee-custom-report.service.js';

const FOUND = 'Record successfully found.';
const NOT_FOUND = 'No such report, or it is private to another user.';
const INVALID = 'Unknown field, or an operator or value the field does not accept.';
const DUPLICATE = 'You already have a custom report with this name.';

/** Tenancy and ownership always come from the verified token. */
const requester = (req: AuthenticatedRequest): ReportRequester => ({
  company_id: req.user!.company_id,
  user_id: req.user!.user_id,
  user: req.user,
});

@ApiTags('reports >> employees >> custom')
@ApiBearerAuth(JWT_AUTH_NAME)
@Controller('reports/employees/custom')
@UseGuards(JwtAuthGuard, PermissionGuard)
@RequirePermissions(EMPLOYEE_REPORT_PERMISSION)
@UsePipes(new ValidationPipe({ transform: true, whitelist: true, forbidNonWhitelisted: true }))
@ApiForbiddenResponse({ description: 'Missing the CORE_HR EXPORT permission.' })
export class EmployeeCustomReportController {
  constructor(
    private readonly reports: EmployeeCustomReportService,
    private readonly files: EmployeeCustomReportExportService,
  ) {}

  @Get('fields')
  @ApiOperation({ summary: 'Fields a custom report can show, filter on or group by' })
  @ApiOkResponse({ type: EmployeeCustomReportFieldsResponseDTO })
  fields(@Req() req: AuthenticatedRequest, @Res({ passthrough: true }) res: Response) {
    res.locals.message = FOUND;
    return this.reports.fields(requester(req));
  }

  @Get('fields/:key/values')
  @ApiOperation({ summary: 'Values of a choice field, with employee counts; search by value' })
  @ApiOkResponse({ type: CustomReportFieldValuesResponseDTO })
  @ApiBadRequestResponse({ description: 'Unknown field, or not a choice field.' })
  fieldValues(
    @Param('key') key: string,
    @Query() dto: CustomReportFieldValuesRequestDTO,
    @Req() req: AuthenticatedRequest,
    @Res({ passthrough: true }) res: Response,
  ) {
    res.locals.message = FOUND;
    return this.reports.fieldValues(requester(req), key, dto);
  }

  @Post('preview')
  @HttpCode(200)
  @ApiOperation({ summary: 'Run a report without saving it' })
  @ApiOkResponse({ type: EmployeeCustomReportRowsResponseDTO })
  @ApiBadRequestResponse({ description: INVALID })
  preview(
    @Body() dto: PreviewEmployeeCustomReportDTO,
    @Req() req: AuthenticatedRequest,
    @Res({ passthrough: true }) res: Response,
  ) {
    res.locals.message = FOUND;
    return this.reports.preview(requester(req), dto);
  }

  @Get()
  @ApiOperation({
    summary: 'My custom reports and the ones shared with the company',
    description: 'A to Z; filter by visibility and category; search by name.',
  })
  @ApiOkResponse({ type: EmployeeCustomReportListResponseDTO })
  list(
    @Query() dto: EmployeeCustomReportListRequestDTO,
    @Req() req: AuthenticatedRequest,
    @Res({ passthrough: true }) res: Response,
  ) {
    res.locals.message = FOUND;
    return this.reports.list(requester(req), dto);
  }

  @Post()
  @ApiOperation({ summary: 'Save a custom report (private unless visibility is COMPANY)' })
  @ApiCreatedResponse({ type: EmployeeCustomReportCreatedResponseDTO })
  @ApiBadRequestResponse({ description: INVALID })
  @ApiConflictResponse({ description: DUPLICATE })
  async create(
    @Body() dto: CreateEmployeeCustomReportDTO,
    @Req() req: AuthenticatedRequest,
    @Res({ passthrough: true }) res: Response,
  ) {
    const report = await this.reports.create(requester(req), dto);
    res.locals.message = 'Custom report saved successfully.';
    return report;
  }

  @Get(':employee_custom_report_id')
  @ApiOperation({ summary: 'A custom report’s settings' })
  @ApiOkResponse({ type: EmployeeCustomReportResponseDTO })
  @ApiNotFoundResponse({ description: NOT_FOUND })
  get(
    @Param('employee_custom_report_id', ParseUUIDPipe) id: string,
    @Req() req: AuthenticatedRequest,
    @Res({ passthrough: true }) res: Response,
  ) {
    res.locals.message = FOUND;
    return this.reports.get(requester(req), id);
  }

  @Get(':employee_custom_report_id/run')
  @ApiOperation({
    summary: 'Run a saved custom report',
    description:
      'Rows keyed by field, limited to the employees the caller may see. Filters narrow the ' +
      'saved conditions; search looks in every column.',
  })
  @ApiOkResponse({ type: EmployeeCustomReportRowsResponseDTO })
  @ApiBadRequestResponse({ description: 'Invalid filter.' })
  @ApiNotFoundResponse({ description: NOT_FOUND })
  run(
    @Param('employee_custom_report_id', ParseUUIDPipe) id: string,
    @Query() dto: RunEmployeeCustomReportDTO,
    @Req() req: AuthenticatedRequest,
    @Res({ passthrough: true }) res: Response,
  ) {
    res.locals.message = FOUND;
    return this.reports.run(requester(req), id, dto);
  }

  @Get(':employee_custom_report_id/download')
  @ApiOperation({
    summary: 'Download a saved custom report as Excel or PDF',
    description:
      'Every row, with the same filters as a run. For large reports use ' +
      'POST /reports/employees/custom-{id}/exports, which builds the file in the background.',
  })
  @ApiProduces(...Object.values(REPORT_MIME).filter((mime) => !mime.startsWith('text/')))
  @ApiOkResponse({ description: 'The report file as an attachment.' })
  @ApiBadRequestResponse({ description: 'Invalid filter or format.' })
  @ApiNotFoundResponse({ description: NOT_FOUND })
  async download(
    @Param('employee_custom_report_id', ParseUUIDPipe) id: string,
    @Query() { format, ...filters }: DownloadEmployeeCustomReportDTO,
    @Req() req: AuthenticatedRequest,
    @Res() res: Response,
  ): Promise<void> {
    const file = await this.files.file(requester(req), id, format, filters);
    res
      .set({
        'Content-Type': file.mime_type,
        'Content-Disposition': `attachment; filename="${file.file_name}"`,
        'Cache-Control': 'private, no-store',
      })
      .send(file.buffer);
  }

  @Patch(':employee_custom_report_id')
  @ApiOperation({ summary: 'Change a custom report (owner only)' })
  @ApiOkResponse({ type: EmployeeCustomReportResponseDTO })
  @ApiBadRequestResponse({ description: INVALID })
  @ApiNotFoundResponse({ description: NOT_FOUND })
  @ApiConflictResponse({ description: DUPLICATE })
  async update(
    @Param('employee_custom_report_id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateEmployeeCustomReportDTO,
    @Req() req: AuthenticatedRequest,
    @Res({ passthrough: true }) res: Response,
  ) {
    const report = await this.reports.update(requester(req), id, dto);
    res.locals.message = 'Custom report saved successfully.';
    return report;
  }

  @Delete(':employee_custom_report_id')
  @ApiOperation({ summary: 'Delete a custom report (owner only; soft delete)' })
  @ApiOkResponse({ type: EmployeeCustomReportDeletedResponseDTO })
  @ApiNotFoundResponse({ description: NOT_FOUND })
  async remove(
    @Param('employee_custom_report_id', ParseUUIDPipe) id: string,
    @Req() req: AuthenticatedRequest,
    @Res({ passthrough: true }) res: Response,
  ) {
    const result = await this.reports.remove(requester(req), id);
    res.locals.message = 'Custom report deleted successfully.';
    return result;
  }
}
