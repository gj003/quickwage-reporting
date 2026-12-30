import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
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
  type Type,
} from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiBearerAuth,
  ApiConflictResponse,
  ApiCreatedResponse,
  ApiForbiddenResponse,
  ApiGoneResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiParam,
  ApiProduces,
  ApiTags,
} from '@nestjs/swagger';
import type { Response } from 'express';
import { RequirePermissions, type RequiredPermission } from 'src/auth/auth.decorators';
import { JwtAuthGuard } from 'src/auth/jwt-auth.guard';
import { PermissionGuard, type AuthenticatedRequest } from 'src/auth/permission.guard';
import { JWT_AUTH_NAME } from 'src/config/swagger.config';
import {
  CreateReportExportDTO,
  ReportExportFormat,
  ReportExportJobCreatedResponseDTO,
  ReportExportJobDeletedResponseDTO,
  ReportExportJobListRequestDTO,
  ReportExportJobListResponseDTO,
  ReportExportJobResponseDTO,
} from './dto/report-export-job.dto';
import {
  ReportColumnsResponseDTO,
  type ReportProvider,
  type ReportRequester,
} from './dto/report-platform.dto';
import {
  CreateReportSavedViewDTO,
  ReportSavedViewCreatedResponseDTO,
  ReportSavedViewDeletedResponseDTO,
  ReportSavedViewListRequestDTO,
  ReportSavedViewListResponseDTO,
  ReportSavedViewResponseDTO,
  UpdateReportSavedViewDTO,
} from './dto/report-saved-view.dto';
import {
  CreateReportScheduleDTO,
  ReportScheduleCreatedResponseDTO,
  ReportScheduleDeletedResponseDTO,
  ReportScheduleListRequestDTO,
  ReportScheduleListResponseDTO,
  ReportScheduleLogsResponseDTO,
  ReportScheduleOptionsResponseDTO,
  ReportScheduleRecipientListResponseDTO,
  ReportScheduleRecipientRequestDTO,
  ReportScheduleResponseDTO,
  ReportScheduleRunListRequestDTO,
  UpdateReportScheduleDTO,
} from './dto/report-schedule.dto';
import { ReportExportService } from './report-export.service';
import { ReportProviderRegistry, findReport } from './report-provider.registry';
import { ReportSavedViewService } from './report-saved-view.service';
import { ReportScheduleService } from './report-schedule.service';

export interface ReportPlatformControllerOptions {
  /** Provider module, e.g. EXPENSE. */
  module: string;
  /** Route prefix, e.g. reports/expenses (must match the provider's basePath). */
  basePath: string;
  /** Permission for every route; omit when the module's reports need only sign-in. */
  permission?: RequiredPermission;
  /** Swagger tag prefix, e.g. "reports >> expenses". */
  tag: string;
  /** Class name prefix (unique Swagger operation ids), e.g. Expense. */
  name: string;
}

const FOUND = 'Record successfully found.';

/** Tenancy and ownership always come from the verified token (roles loaded by PermissionGuard). */
const requester = (req: AuthenticatedRequest): ReportRequester => ({
  company_id: req.user!.company_id,
  user_id: req.user!.user_id,
  user: req.user,
});

/**
 * Builds the shared report endpoints for one module under its own path and
 * permission: columns, downloads, saved views and schedules. Register the
 * returned class in the module's `controllers`, before routes with `:type`
 * GET parameters of its own.
 */
export function createReportPlatformController(
  options: ReportPlatformControllerOptions,
): Type<unknown> {
  const forbidden = options.permission
    ? `Missing the ${options.permission.module} ${options.permission.action} permission.`
    : 'Not allowed.';

  @ApiTags(options.tag)
  @ApiBearerAuth(JWT_AUTH_NAME)
  @Controller(options.basePath)
  @UseGuards(JwtAuthGuard, PermissionGuard)
  @RequirePermissions(...(options.permission ? [options.permission] : []))
  @UsePipes(new ValidationPipe({ transform: true, whitelist: true, forbidNonWhitelisted: true }))
  @ApiForbiddenResponse({ description: forbidden })
  class ReportPlatformController {
    constructor(
      readonly registry: ReportProviderRegistry,
      readonly exports: ReportExportService,
      readonly views: ReportSavedViewService,
      readonly schedules: ReportScheduleService,
    ) {}

    get provider(): ReportProvider {
      return this.registry.get(options.module);
    }

    // --- downloads -----------------------------------------------------------------

    @Get('exports')
    @ApiOperation({
      summary: 'My report downloads',
      description: 'Newest first; filter by status, report_type, format; search by code or title.',
    })
    @ApiOkResponse({ type: ReportExportJobListResponseDTO })
    listExports(
      @Query() dto: ReportExportJobListRequestDTO,
      @Req() req: AuthenticatedRequest,
      @Res({ passthrough: true }) res: Response,
    ) {
      res.locals.message = FOUND;
      return this.exports.list(options.module, requester(req), dto);
    }

    @Get('exports/:report_export_job_id')
    @ApiOperation({
      summary: 'Report download status',
      description: 'Poll until COMPLETED (download_ready) or FAILED.',
    })
    @ApiOkResponse({ type: ReportExportJobResponseDTO })
    @ApiNotFoundResponse({ description: 'No such download for this user.' })
    async getExport(
      @Param('report_export_job_id', ParseUUIDPipe) id: string,
      @Req() req: AuthenticatedRequest,
      @Res({ passthrough: true }) res: Response,
    ) {
      const job = await this.exports.get(options.module, requester(req), id);
      res.locals.message = job.message;
      return job;
    }

    @Get('exports/:report_export_job_id/download')
    @ApiOperation({ summary: 'Download a finished report file' })
    @ApiProduces(
      'application/pdf',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    )
    @ApiOkResponse({ description: 'The report file as an attachment.' })
    @ApiConflictResponse({ description: 'Still being generated, or failed.' })
    @ApiGoneResponse({ description: 'The download has expired.' })
    @ApiNotFoundResponse({ description: 'No such download for this user.' })
    async download(
      @Param('report_export_job_id', ParseUUIDPipe) id: string,
      @Req() req: AuthenticatedRequest,
      @Res() res: Response,
    ): Promise<void> {
      const file = await this.exports.download(options.module, requester(req), id);
      res
        .set({
          'Content-Type': file.mime_type,
          'Content-Disposition': `attachment; filename="${file.file_name.replace(/[^\w.-]/g, '_')}"`,
          'Content-Length': String(file.content.length),
          'Cache-Control': 'private, no-store',
        })
        .send(file.content);
    }

    @Delete('exports/:report_export_job_id')
    @ApiOperation({ summary: 'Remove a report download from my list (soft delete)' })
    @ApiOkResponse({ type: ReportExportJobDeletedResponseDTO })
    @ApiNotFoundResponse({ description: 'No such download for this user.' })
    async removeExport(
      @Param('report_export_job_id', ParseUUIDPipe) id: string,
      @Req() req: AuthenticatedRequest,
      @Res({ passthrough: true }) res: Response,
    ) {
      const result = await this.exports.remove(options.module, requester(req), id);
      res.locals.message = 'Report export deleted successfully.';
      return result;
    }

    // --- saved views ----------------------------------------------------------------

    @Get('views')
    @ApiOperation({
      summary: 'My saved report views',
      description: 'Default view first; filter by report_type; search by name.',
    })
    @ApiOkResponse({ type: ReportSavedViewListResponseDTO })
    listViews(
      @Query() dto: ReportSavedViewListRequestDTO,
      @Req() req: AuthenticatedRequest,
      @Res({ passthrough: true }) res: Response,
    ) {
      res.locals.message = FOUND;
      return this.views.list(this.provider, requester(req), dto);
    }

    @Post('views')
    @ApiOperation({
      summary: 'Save As New',
      description: 'Saves filters, columns and table options as a named view.',
    })
    @ApiCreatedResponse({ type: ReportSavedViewCreatedResponseDTO })
    @ApiConflictResponse({ description: 'A view with this name already exists for the report.' })
    createView(
      @Body() dto: CreateReportSavedViewDTO,
      @Req() req: AuthenticatedRequest,
      @Res({ passthrough: true }) res: Response,
    ) {
      res.locals.message = 'Report view saved successfully.';
      return this.views.create(this.provider, requester(req), dto);
    }

    @Get('views/:report_saved_view_id')
    @ApiOperation({ summary: 'Open a saved view' })
    @ApiOkResponse({ type: ReportSavedViewResponseDTO })
    @ApiNotFoundResponse({ description: 'No such view for this user.' })
    getView(
      @Param('report_saved_view_id', ParseUUIDPipe) id: string,
      @Req() req: AuthenticatedRequest,
      @Res({ passthrough: true }) res: Response,
    ) {
      res.locals.message = FOUND;
      return this.views.get(this.provider, requester(req), id);
    }

    @Patch('views/:report_saved_view_id')
    @ApiOperation({
      summary: 'Save, Rename or set as default',
      description:
        'Any of name (Rename), filters/columns/show_column_filters (Save) and is_default.',
    })
    @ApiOkResponse({ type: ReportSavedViewResponseDTO })
    @ApiNotFoundResponse({ description: 'No such view for this user.' })
    @ApiConflictResponse({ description: 'A view with this name already exists for the report.' })
    updateView(
      @Param('report_saved_view_id', ParseUUIDPipe) id: string,
      @Body() dto: UpdateReportSavedViewDTO,
      @Req() req: AuthenticatedRequest,
      @Res({ passthrough: true }) res: Response,
    ) {
      res.locals.message = 'Report view saved successfully.';
      return this.views.update(this.provider, requester(req), id, dto);
    }

    @Delete('views/:report_saved_view_id')
    @ApiOperation({ summary: 'Delete a saved view (soft delete)' })
    @ApiOkResponse({ type: ReportSavedViewDeletedResponseDTO })
    @ApiNotFoundResponse({ description: 'No such view for this user.' })
    removeView(
      @Param('report_saved_view_id', ParseUUIDPipe) id: string,
      @Req() req: AuthenticatedRequest,
      @Res({ passthrough: true }) res: Response,
    ) {
      res.locals.message = 'Report view deleted successfully.';
      return this.views.remove(this.provider, requester(req), id);
    }

    // --- schedules ------------------------------------------------------------------

    @Get('schedules/options')
    @ApiOperation({
      summary: 'Create a Schedule: form options',
      description:
        'Reports available for scheduling, frequencies, times, time zones, days, formats, limits and defaults.',
    })
    @ApiOkResponse({ type: ReportScheduleOptionsResponseDTO })
    scheduleOptions(@Res({ passthrough: true }) res: Response) {
      res.locals.message = FOUND;
      return this.schedules.options(this.provider);
    }

    @Get('schedules/recipients')
    @ApiOperation({
      summary: 'Search employees for Recipients / CC',
      description: 'Active employees of your company.',
    })
    @ApiOkResponse({ type: ReportScheduleRecipientListResponseDTO })
    scheduleRecipients(
      @Query() dto: ReportScheduleRecipientRequestDTO,
      @Req() req: AuthenticatedRequest,
      @Res({ passthrough: true }) res: Response,
    ) {
      res.locals.message = FOUND;
      return this.schedules.recipients(req.user!.company_id, dto);
    }

    @Get('schedules')
    @ApiOperation({
      summary: 'Scheduled reports',
      description: 'Your schedules; filter by report, frequency or status; search by name.',
    })
    @ApiOkResponse({ type: ReportScheduleListResponseDTO })
    listSchedules(
      @Query() dto: ReportScheduleListRequestDTO,
      @Req() req: AuthenticatedRequest,
      @Res({ passthrough: true }) res: Response,
    ) {
      res.locals.message = FOUND;
      return this.schedules.list(this.provider, requester(req), dto);
    }

    @Post('schedules')
    @ApiOperation({
      summary: 'Schedule a report',
      description:
        'Emails the report on the chosen frequency. Recipients get the data regardless of their own access (confirm in the UI).',
    })
    @ApiCreatedResponse({ type: ReportScheduleCreatedResponseDTO })
    createSchedule(
      @Body() dto: CreateReportScheduleDTO,
      @Req() req: AuthenticatedRequest,
      @Res({ passthrough: true }) res: Response,
    ) {
      res.locals.message = 'Report scheduled successfully.';
      return this.schedules.create(this.provider, requester(req), dto);
    }

    @Get('schedules/:report_schedule_id')
    @ApiOperation({ summary: 'Open a schedule (Edit Schedule form)' })
    @ApiOkResponse({ type: ReportScheduleResponseDTO })
    @ApiNotFoundResponse({ description: 'No such schedule for this user.' })
    getSchedule(
      @Param('report_schedule_id', ParseUUIDPipe) id: string,
      @Req() req: AuthenticatedRequest,
      @Res({ passthrough: true }) res: Response,
    ) {
      res.locals.message = FOUND;
      return this.schedules.get(this.provider, requester(req), id);
    }

    @Patch('schedules/:report_schedule_id')
    @ApiOperation({
      summary: 'Edit Schedule',
      description: 'Any field; status pauses or resumes it.',
    })
    @ApiOkResponse({ type: ReportScheduleResponseDTO })
    @ApiNotFoundResponse({ description: 'No such schedule for this user.' })
    updateSchedule(
      @Param('report_schedule_id', ParseUUIDPipe) id: string,
      @Body() dto: UpdateReportScheduleDTO,
      @Req() req: AuthenticatedRequest,
      @Res({ passthrough: true }) res: Response,
    ) {
      res.locals.message = 'Report schedule updated successfully.';
      return this.schedules.update(this.provider, requester(req), id, dto);
    }

    @Get('schedules/:report_schedule_id/logs')
    @ApiOperation({
      summary: 'View Logs',
      description: 'Next trigger, last modified (by), created, and the delivery history.',
    })
    @ApiOkResponse({ type: ReportScheduleLogsResponseDTO })
    @ApiNotFoundResponse({ description: 'No such schedule for this user.' })
    scheduleLogs(
      @Param('report_schedule_id', ParseUUIDPipe) id: string,
      @Query() dto: ReportScheduleRunListRequestDTO,
      @Req() req: AuthenticatedRequest,
      @Res({ passthrough: true }) res: Response,
    ) {
      res.locals.message = FOUND;
      return this.schedules.logs(this.provider, requester(req), id, dto);
    }

    @Delete('schedules/:report_schedule_id')
    @ApiOperation({ summary: 'Delete Schedule (soft delete; stops future emails)' })
    @ApiOkResponse({ type: ReportScheduleDeletedResponseDTO })
    @ApiNotFoundResponse({ description: 'No such schedule for this user.' })
    removeSchedule(
      @Param('report_schedule_id', ParseUUIDPipe) id: string,
      @Req() req: AuthenticatedRequest,
      @Res({ passthrough: true }) res: Response,
    ) {
      res.locals.message = 'Report schedule deleted successfully.';
      return this.schedules.remove(this.provider, requester(req), id);
    }

    // --- per report (parameterised routes last) -------------------------------------------

    @Get(':type/columns')
    @ApiOperation({
      summary: 'Report columns',
      description:
        'Every column the report can show, in default order, for Customise Columns, views, downloads and schedules.',
    })
    @ApiParam({ name: 'type', description: 'Report type of this module.' })
    @ApiOkResponse({ type: ReportColumnsResponseDTO })
    @ApiNotFoundResponse({ description: 'Unknown report type.' })
    async columns(
      @Param('type') type: string,
      @Req() req: AuthenticatedRequest,
      @Res({ passthrough: true }) res: Response,
    ) {
      const report = await findReport(this.provider, type, requester(req));
      const columns = this.provider.companyColumns
        ? await this.provider.companyColumns(type, requester(req))
        : this.provider.columns(type);
      res.locals.message = FOUND;
      return {
        module: options.module,
        type,
        title: report.title,
        columns: columns.map((column, index) => ({
          key: column.key,
          label: column.label,
          kind: column.kind,
          position: index + 1,
          default_visible: column.default_visible ?? true,
        })),
      };
    }

    @Post(':type/exports')
    @ApiOperation({
      summary: 'Download a report (start an export)',
      description:
        'Builds the full report as pdf or xlsx. Ready within a few seconds: returned COMPLETED with download_path. ' +
        'Otherwise PROCESSING with an in-progress message; it continues in the background and the user is notified when it is ready.',
    })
    @ApiParam({ name: 'type', description: 'Report type of this module.' })
    @ApiCreatedResponse({ type: ReportExportJobCreatedResponseDTO })
    @ApiNotFoundResponse({ description: 'Unknown report type.' })
    @ApiBadRequestResponse({
      description: 'Invalid filters, or a format the report does not offer.',
    })
    async createExport(
      @Param('type') type: string,
      @Body() dto: CreateReportExportDTO,
      @Req() req: AuthenticatedRequest,
      @Res({ passthrough: true }) res: Response,
    ) {
      const who = requester(req);
      const report = await findReport(this.provider, type, who);
      // Text upload files only for reports that list them.
      const offered = report.formats ?? [ReportExportFormat.XLSX, ReportExportFormat.PDF];
      if (!offered.includes(dto.format))
        throw new BadRequestException(
          `${report.title} can be downloaded as: ${offered.join(', ')}.`,
        );
      const request = await this.provider.exportRequest(
        type,
        who,
        dto.format,
        dto.filters ?? {},
        dto.columns,
      );
      const job = await this.exports.start(who, request);
      res.locals.message = job.message;
      return job;
    }
  }

  Object.defineProperty(ReportPlatformController, 'name', {
    value: `${options.name}ReportPlatformController`,
  });
  return ReportPlatformController;
}
