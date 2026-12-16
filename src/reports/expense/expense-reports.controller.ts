import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseEnumPipe,
  ParseUUIDPipe,
  Post,
  Query,
  Req,
  Res,
  UseGuards,
  UsePipes,
  ValidationPipe,
} from '@nestjs/common';
import {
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
import { RequirePermissions } from 'src/auth/auth.decorators';
import { JwtAuthGuard } from 'src/auth/jwt-auth.guard';
import { PermissionGuard, type AuthenticatedRequest } from 'src/auth/permission.guard';
import { JWT_AUTH_NAME } from 'src/config/swagger.config';
import {
  AdvanceRequestResponseDTO,
  AdvanceSettlementResponseDTO,
  CostCenterWiseExpenseResponseDTO,
  ExpenseCategorySummaryResponseDTO,
  ExpenseClaimBreakupResponseDTO,
  ExpenseClaimPaidOutsidePayrollResponseDTO,
  ExpenseClaimResponseDTO,
  ExpenseClaimYetToBePaidResponseDTO,
  ExpenseReportCatalogRequestDTO,
  EXPENSE_REPORT_PERMISSION,
  ExpenseReportCatalogResponseDTO,
  ExpenseReportColumnsResponseDTO,
  ExpenseReportFilterOptionsResponseDTO,
  ExpenseReportRequestDTO,
  ExpenseReportType,
  ProjectWiseExpenseResponseDTO,
  TravelDeskBookingHistoryResponseDTO,
} from './dto/expense-report.dto';
import {
  ExpenseReportExportRequestDTO,
  ReportExportJobCreatedResponseDTO,
  ReportExportJobDeletedResponseDTO,
  ReportExportJobListRequestDTO,
  ReportExportJobListResponseDTO,
  ReportExportJobResponseDTO,
} from './dto/report-export-job.dto';
import { ExpenseReportService } from './expense-report.service';
import { ReportExportService } from './report-export.service';

const FOUND = 'Record successfully found.';

@ApiTags('reports >> expenses')
@ApiBearerAuth(JWT_AUTH_NAME)
@Controller('reports/expenses')
@UseGuards(JwtAuthGuard, PermissionGuard)
@RequirePermissions(EXPENSE_REPORT_PERMISSION)
@UsePipes(new ValidationPipe({ transform: true, whitelist: true, forbidNonWhitelisted: true }))
@ApiForbiddenResponse({ description: 'Missing the EXPENSE VIEW_EXPENSE_DASHBOARD permission.' })
export class ExpenseReportsController {
  constructor(
    private readonly reports: ExpenseReportService,
    private readonly exports: ReportExportService,
  ) {}

  // --- catalog & filters ----------------------------------------------------------

  @Get()
  @ApiOperation({
    summary: 'Expense & Advance Reports catalog',
    description: 'Lists the available expense reports with their filters and columns.',
  })
  @ApiOkResponse({ type: ExpenseReportCatalogResponseDTO })
  catalog(@Query() dto: ExpenseReportCatalogRequestDTO, @Res({ passthrough: true }) res: Response) {
    res.locals.message = FOUND;
    return this.reports.catalog(dto);
  }

  @Get('filters')
  @ApiOperation({
    summary: 'Expense report filter options',
    description:
      'Dropdown options for the report filters: business units, departments, locations, legal entities, cost centers, projects, currencies, statuses and payment modes.',
  })
  @ApiOkResponse({ type: ExpenseReportFilterOptionsResponseDTO })
  filters(@Req() req: AuthenticatedRequest, @Res({ passthrough: true }) res: Response) {
    res.locals.message = FOUND;
    return this.reports.filterOptions(req.user!.company_id);
  }

  @Get(':type/columns')
  @ApiOperation({
    summary: 'Report columns',
    description:
      'Every column the report can show, in default order, for Customise Columns, saved views, exports and schedules.',
  })
  @ApiParam({ name: 'type', enum: ExpenseReportType, enumName: 'ExpenseReportType' })
  @ApiOkResponse({ type: ExpenseReportColumnsResponseDTO })
  columns(
    @Param('type', new ParseEnumPipe(ExpenseReportType)) type: ExpenseReportType,
    @Res({ passthrough: true }) res: Response,
  ) {
    res.locals.message = FOUND;
    return this.reports.columns(type);
  }

  // --- exports (download, in-progress status, history) ----------------------------

  @Post(':type/exports')
  @ApiOperation({
    summary: 'Download a report (start an export)',
    description:
      'Generates the full report as a pdf or xlsx file. If it is ready within a few seconds the job is returned as COMPLETED with a download_path. ' +
      'Otherwise it is returned as PROCESSING with an in-progress message; generation continues in the background and the user is notified (inbox + push) when the file is ready.',
  })
  @ApiParam({ name: 'type', enum: ExpenseReportType, enumName: 'ExpenseReportType' })
  @ApiCreatedResponse({ type: ReportExportJobCreatedResponseDTO })
  async createExport(
    @Param('type', new ParseEnumPipe(ExpenseReportType)) type: ExpenseReportType,
    @Body() dto: ExpenseReportExportRequestDTO,
    @Req() req: AuthenticatedRequest,
    @Res({ passthrough: true }) res: Response,
  ) {
    const user = req.user!;
    const { format, columns, ...filters } = dto;
    const request = this.reports.exportRequest(type, user.company_id, format, filters, columns);
    const job = await this.exports.start(
      { company_id: user.company_id, user_id: user.user_id },
      request,
    );
    res.locals.message = job.message;
    return job;
  }

  @Get('exports')
  @ApiOperation({
    summary: 'My report downloads',
    description: 'Report exports requested by the logged-in user, newest first.',
  })
  @ApiOkResponse({ type: ReportExportJobListResponseDTO })
  listExports(
    @Query() dto: ReportExportJobListRequestDTO,
    @Req() req: AuthenticatedRequest,
    @Res({ passthrough: true }) res: Response,
  ) {
    res.locals.message = FOUND;
    return this.exports.list(requester(req), dto);
  }

  @Get('exports/:report_export_job_id')
  @ApiOperation({
    summary: 'Report export status',
    description: 'Poll this until status is COMPLETED (download_ready) or FAILED.',
  })
  @ApiOkResponse({ type: ReportExportJobResponseDTO })
  @ApiNotFoundResponse({ description: 'No such export for this user.' })
  async getExport(
    @Param('report_export_job_id', ParseUUIDPipe) id: string,
    @Req() req: AuthenticatedRequest,
    @Res({ passthrough: true }) res: Response,
  ) {
    const job = await this.exports.get(requester(req), id);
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
  @ApiConflictResponse({ description: 'The report is still being generated, or it failed.' })
  @ApiGoneResponse({ description: 'The download has expired.' })
  @ApiNotFoundResponse({ description: 'No such export for this user.' })
  async download(
    @Param('report_export_job_id', ParseUUIDPipe) id: string,
    @Req() req: AuthenticatedRequest,
    @Res() res: Response,
  ): Promise<void> {
    const file = await this.exports.download(requester(req), id);
    const asciiName = file.file_name.replace(/[^\w.-]/g, '_');
    res
      .set({
        'Content-Type': file.mime_type,
        'Content-Disposition': `attachment; filename="${asciiName}"`,
        'Content-Length': String(file.content.length),
        'Cache-Control': 'private, no-store',
      })
      .send(file.content);
  }

  @Delete('exports/:report_export_job_id')
  @ApiOperation({ summary: 'Remove a report download from my list (soft delete)' })
  @ApiOkResponse({ type: ReportExportJobDeletedResponseDTO })
  @ApiNotFoundResponse({ description: 'No such export for this user.' })
  async removeExport(
    @Param('report_export_job_id', ParseUUIDPipe) id: string,
    @Req() req: AuthenticatedRequest,
    @Res({ passthrough: true }) res: Response,
  ) {
    const result = await this.exports.remove(requester(req), id);
    res.locals.message = 'Report export deleted successfully.';
    return result;
  }

  // --- run reports (paginated JSON) -------------------------------------------------

  @Get(ExpenseReportType.TRAVEL_DESK_BOOKING_HISTORY)
  @ApiOperation({
    summary: 'Travel Desk Booking History Report',
    description: 'The booking requests that were handled in the past. Date filter: Submitted On.',
  })
  @ApiOkResponse({ type: TravelDeskBookingHistoryResponseDTO })
  travelDeskBookingHistory(
    @Query() dto: ExpenseReportRequestDTO,
    @Req() req: AuthenticatedRequest,
    @Res({ passthrough: true }) res: Response,
  ) {
    return this.run(ExpenseReportType.TRAVEL_DESK_BOOKING_HISTORY, dto, req, res);
  }

  @Get(ExpenseReportType.ADVANCE_REQUESTS)
  @ApiOperation({
    summary: 'Advance Request Report',
    description:
      'The advance requests that were submitted in a given time range. Date filter: Submitted On.',
  })
  @ApiOkResponse({ type: AdvanceRequestResponseDTO })
  advanceRequests(
    @Query() dto: ExpenseReportRequestDTO,
    @Req() req: AuthenticatedRequest,
    @Res({ passthrough: true }) res: Response,
  ) {
    return this.run(ExpenseReportType.ADVANCE_REQUESTS, dto, req, res);
  }

  @Get(ExpenseReportType.ADVANCE_SETTLEMENTS)
  @ApiOperation({
    summary: 'Advance Settlement Request Report',
    description:
      'The advance settlement requests that were submitted in a given time range. Date filter: Submitted On.',
  })
  @ApiOkResponse({ type: AdvanceSettlementResponseDTO })
  advanceSettlements(
    @Query() dto: ExpenseReportRequestDTO,
    @Req() req: AuthenticatedRequest,
    @Res({ passthrough: true }) res: Response,
  ) {
    return this.run(ExpenseReportType.ADVANCE_SETTLEMENTS, dto, req, res);
  }

  @Get(ExpenseReportType.COST_CENTER_WISE_EXPENSES)
  @ApiOperation({
    summary: 'Cost Center-wise Expenses Report',
    description:
      'Expenses that are linked to cost centers in a given time range. Date filter: Submitted On.',
  })
  @ApiOkResponse({ type: CostCenterWiseExpenseResponseDTO })
  costCenterWiseExpenses(
    @Query() dto: ExpenseReportRequestDTO,
    @Req() req: AuthenticatedRequest,
    @Res({ passthrough: true }) res: Response,
  ) {
    return this.run(ExpenseReportType.COST_CENTER_WISE_EXPENSES, dto, req, res);
  }

  @Get(ExpenseReportType.EXPENSE_CATEGORY_SUMMARY)
  @ApiOperation({
    summary: 'Expense Category Summary Report',
    description:
      'Amount paid to employees for each expense category in the specified time range. Date filter: Paid On Date.',
  })
  @ApiOkResponse({ type: ExpenseCategorySummaryResponseDTO })
  expenseCategorySummary(
    @Query() dto: ExpenseReportRequestDTO,
    @Req() req: AuthenticatedRequest,
    @Res({ passthrough: true }) res: Response,
  ) {
    return this.run(ExpenseReportType.EXPENSE_CATEGORY_SUMMARY, dto, req, res);
  }

  @Get(ExpenseReportType.EXPENSE_CLAIMS)
  @ApiOperation({
    summary: 'Expense Claim Report',
    description:
      'Claims that are submitted by employees in a given time range. Date filter: Submitted On.',
  })
  @ApiOkResponse({ type: ExpenseClaimResponseDTO })
  expenseClaims(
    @Query() dto: ExpenseReportRequestDTO,
    @Req() req: AuthenticatedRequest,
    @Res({ passthrough: true }) res: Response,
  ) {
    return this.run(ExpenseReportType.EXPENSE_CLAIMS, dto, req, res);
  }

  @Get(ExpenseReportType.EXPENSE_CLAIM_BREAKUP)
  @ApiOperation({
    summary: 'Expense Claim Breakup Report',
    description:
      'Expenses that are a part of the claims submitted by employees in a given time range. Date filter: Submitted On.',
  })
  @ApiOkResponse({ type: ExpenseClaimBreakupResponseDTO })
  expenseClaimBreakup(
    @Query() dto: ExpenseReportRequestDTO,
    @Req() req: AuthenticatedRequest,
    @Res({ passthrough: true }) res: Response,
  ) {
    return this.run(ExpenseReportType.EXPENSE_CLAIM_BREAKUP, dto, req, res);
  }

  @Get(ExpenseReportType.EXPENSE_CLAIMS_PAID_OUTSIDE_PAYROLL)
  @ApiOperation({
    summary: 'Expense Claim Paid Outside Payroll',
    description:
      'Expense claims that are paid outside payroll in a given time range. Date filter: Paid On Date.',
  })
  @ApiOkResponse({ type: ExpenseClaimPaidOutsidePayrollResponseDTO })
  expenseClaimsPaidOutsidePayroll(
    @Query() dto: ExpenseReportRequestDTO,
    @Req() req: AuthenticatedRequest,
    @Res({ passthrough: true }) res: Response,
  ) {
    return this.run(ExpenseReportType.EXPENSE_CLAIMS_PAID_OUTSIDE_PAYROLL, dto, req, res);
  }

  @Get(ExpenseReportType.EXPENSE_CLAIMS_YET_TO_BE_PAID_OUTSIDE_PAYROLL)
  @ApiOperation({
    summary: 'Expense Claim Yet To Be Paid Outside Payroll',
    description:
      'Approved expense claims that are yet to be paid outside payroll, with bank details. Date filter: scheduled Pay Date.',
  })
  @ApiOkResponse({ type: ExpenseClaimYetToBePaidResponseDTO })
  expenseClaimsYetToBePaidOutsidePayroll(
    @Query() dto: ExpenseReportRequestDTO,
    @Req() req: AuthenticatedRequest,
    @Res({ passthrough: true }) res: Response,
  ) {
    return this.run(ExpenseReportType.EXPENSE_CLAIMS_YET_TO_BE_PAID_OUTSIDE_PAYROLL, dto, req, res);
  }

  @Get(ExpenseReportType.PROJECT_WISE_EXPENSES)
  @ApiOperation({
    summary: 'Project-wise Expenses Report',
    description:
      'Expenses that are linked to projects in a given time range. Date filter: Submitted On.',
  })
  @ApiOkResponse({ type: ProjectWiseExpenseResponseDTO })
  projectWiseExpenses(
    @Query() dto: ExpenseReportRequestDTO,
    @Req() req: AuthenticatedRequest,
    @Res({ passthrough: true }) res: Response,
  ) {
    return this.run(ExpenseReportType.PROJECT_WISE_EXPENSES, dto, req, res);
  }

  private run(
    type: ExpenseReportType,
    dto: ExpenseReportRequestDTO,
    req: AuthenticatedRequest,
    res: Response,
  ) {
    res.locals.message = FOUND;
    return this.reports.run(type, req.user!.company_id, dto);
  }
}

/** Tenancy and ownership always come from the verified token, never the request. */
function requester(req: AuthenticatedRequest) {
  return { company_id: req.user!.company_id, user_id: req.user!.user_id };
}
