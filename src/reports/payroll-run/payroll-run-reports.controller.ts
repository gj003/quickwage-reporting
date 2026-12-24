import {
  Controller,
  Get,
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
  ApiForbiddenResponse,
  ApiNotImplementedResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import type { Response } from 'express';
import { RequirePermissions } from 'src/auth/auth.decorators';
import { JwtAuthGuard } from 'src/auth/jwt-auth.guard';
import { PermissionGuard, type AuthenticatedRequest } from 'src/auth/permission.guard';
import { JWT_AUTH_NAME } from 'src/config/swagger.config';
import { PayrollReportCatalogRequestDTO } from '../payroll/dto/payroll-report.dto';
import {
  PAYROLL_RUN_REPORT_PERMISSION,
  PayrollRunCatalogResponseDTO,
  PayrollRunFilterOptionsResponseDTO,
  PayrollRunReportRequestDTO,
  PayrollRunReportType,
  PayrollRunResponseDTOs,
} from './dto/payroll-run-report.dto';
import { PayrollRunReportService } from './payroll-run-report.service';

const FOUND = 'Record successfully found.';
const MISSING_REQUIRED =
  'A required filter is missing ("Please select … and click run"), or the months are invalid.';
const T = PayrollRunReportType;

const UNAVAILABLE_TYPES = [
  T.AIR_TICKET_ADVANCE_ACCRUAL,
  T.GRATUITY_EXCLUDING_LOP,
  T.GRATUITY_MONTHLY_ACCRUAL,
];

/**
 * Payroll run report catalog, filter options and runs (paginated JSON).
 * Columns, downloads (in-progress + notification), saved views and schedules
 * are served by the platform controller under the same path (see
 * payroll-run-reports.module.ts). Every report reads finalized payroll.
 */
@ApiTags('reports >> payroll run')
@ApiBearerAuth(JWT_AUTH_NAME)
@Controller('reports/payroll-run')
@UseGuards(JwtAuthGuard, PermissionGuard)
@RequirePermissions(PAYROLL_RUN_REPORT_PERMISSION)
@UsePipes(new ValidationPipe({ transform: true, whitelist: true, forbidNonWhitelisted: true }))
@ApiForbiddenResponse({ description: 'Missing the PAYROLL PAYROLL_REPORTS permission.' })
export class PayrollRunReportsController {
  constructor(private readonly reports: PayrollRunReportService) {}

  @Get()
  @ApiOperation({
    summary: 'Payroll run reports catalog',
    description:
      'Lists the payroll run reports with their filters, required filters, columns, download formats, whether each can be scheduled, whether Keka shows it as a grid or a file (`output`), and whether HRMS has data for it (`available`).',
  })
  @ApiOkResponse({ type: PayrollRunCatalogResponseDTO })
  catalog(@Query() dto: PayrollReportCatalogRequestDTO, @Res({ passthrough: true }) res: Response) {
    res.locals.message = FOUND;
    return this.reports.catalog(dto);
  }

  @Get('filters')
  @ApiOperation({
    summary: 'Payroll run report filter options',
    description:
      'Dropdown options: countries, pay groups, finalized payroll months per pay group (Year / Month), financial years, bonus types and cycles, date presets, employment statuses, job titles, cost centers, business units, departments and locations.',
  })
  @ApiOkResponse({ type: PayrollRunFilterOptionsResponseDTO })
  filters(@Req() req: AuthenticatedRequest, @Res({ passthrough: true }) res: Response) {
    res.locals.message = FOUND;
    return this.reports.filterOptions(req.user!.company_id);
  }

  @Get(UNAVAILABLE_TYPES)
  @ApiOperation({
    summary:
      'Payroll run reports without HRMS data (air ticket accrual, gratuity accrual / excluding LOP)',
    description:
      'Listed in the catalog with available=false. Running them returns 501 with the reason until HRMS records the data.',
  })
  @ApiNotImplementedResponse({ description: 'HRMS has no data for this report yet.' })
  unavailable(@Req() req: AuthenticatedRequest) {
    const type = req.path.split('/').filter(Boolean).pop() as PayrollRunReportType;
    return this.reports.assertAvailable(type);
  }

  // --- run reports (paginated JSON) -------------------------------------------------

  @Get(T.ANNUAL_COST)
  @ApiOperation({
    summary: 'Annual Cost Report',
    description:
      'Per employee, the finalized payroll of a financial year: earnings by component, gross to net, employer contributions and total cost. Required: Pay Group, Financial Year.',
  })
  @ApiOkResponse({ type: PayrollRunResponseDTOs[T.ANNUAL_COST] })
  @ApiBadRequestResponse({ description: MISSING_REQUIRED })
  annualCost(
    @Query() dto: PayrollRunReportRequestDTO,
    @Req() req: AuthenticatedRequest,
    @Res({ passthrough: true }) res: Response,
  ) {
    return this.run(T.ANNUAL_COST, dto, req, res);
  }

  @Get(T.ARREAR)
  @ApiOperation({
    summary: 'Monthly Arrear Report',
    description:
      'LOP reversal arrears paid in a finalized payroll month. Required: Pay Group, Year, Month.',
  })
  @ApiOkResponse({ type: PayrollRunResponseDTOs[T.ARREAR] })
  @ApiBadRequestResponse({ description: MISSING_REQUIRED })
  arrearReport(
    @Query() dto: PayrollRunReportRequestDTO,
    @Req() req: AuthenticatedRequest,
    @Res({ passthrough: true }) res: Response,
  ) {
    return this.run(T.ARREAR, dto, req, res);
  }

  @Get(T.EMPLOYEE_COMPONENT_COMPARE)
  @ApiOperation({
    summary: 'Employee Component Compare',
    description:
      'Gross pay, payable days and LOP days of each employee in two months, with % change, reason and component differences. Required: Pay Group, Year One, Month One, Year Two, Month Two (after Month One).',
  })
  @ApiOkResponse({ type: PayrollRunResponseDTOs[T.EMPLOYEE_COMPONENT_COMPARE] })
  @ApiBadRequestResponse({ description: MISSING_REQUIRED })
  componentCompare(
    @Query() dto: PayrollRunReportRequestDTO,
    @Req() req: AuthenticatedRequest,
    @Res({ passthrough: true }) res: Response,
  ) {
    return this.run(T.EMPLOYEE_COMPONENT_COMPARE, dto, req, res);
  }

  @Get(T.CONTRIBUTION_DEDUCTION_RECONCILIATION)
  @ApiOperation({
    summary: 'Deductions and Contributions Reconciliation',
    description:
      'Statutory contributions, income tax and other deductions of two months, one row per component. Required: Pay Group, Year One, Month One, Year Two, Month Two.',
  })
  @ApiOkResponse({ type: PayrollRunResponseDTOs[T.CONTRIBUTION_DEDUCTION_RECONCILIATION] })
  @ApiBadRequestResponse({ description: MISSING_REQUIRED })
  contributionReconciliation(
    @Query() dto: PayrollRunReportRequestDTO,
    @Req() req: AuthenticatedRequest,
    @Res({ passthrough: true }) res: Response,
  ) {
    return this.run(T.CONTRIBUTION_DEDUCTION_RECONCILIATION, dto, req, res);
  }

  @Get(T.COST_REPORT)
  @ApiOperation({
    summary: 'Cost Report',
    description:
      'Per employee, the finalized payroll of a month range (up to 24 months). Required: Pay Group, From Year, From Month, To Year, To Month. Not schedulable.',
  })
  @ApiOkResponse({ type: PayrollRunResponseDTOs[T.COST_REPORT] })
  @ApiBadRequestResponse({ description: MISSING_REQUIRED })
  costReport(
    @Query() dto: PayrollRunReportRequestDTO,
    @Req() req: AuthenticatedRequest,
    @Res({ passthrough: true }) res: Response,
  ) {
    return this.run(T.COST_REPORT, dto, req, res);
  }

  @Get(T.EARNED_BONUS)
  @ApiOperation({
    summary: 'Earned Bonus Report',
    description:
      'Bonus of a type due in a bonus cycle (April-March) per employee: amount, payment status, payout month, paid and remaining. Required: Pay Group, Bonus (bonus_type), Bonus Cycle.',
  })
  @ApiOkResponse({ type: PayrollRunResponseDTOs[T.EARNED_BONUS] })
  @ApiBadRequestResponse({ description: MISSING_REQUIRED })
  earnedBonus(
    @Query() dto: PayrollRunReportRequestDTO,
    @Req() req: AuthenticatedRequest,
    @Res({ passthrough: true }) res: Response,
  ) {
    return this.run(T.EARNED_BONUS, dto, req, res);
  }

  @Get(T.EMPLOYEE_PAYROLL_STATUS)
  @ApiOperation({
    summary: 'Employee Payroll Status',
    description:
      'Payroll status (Executed, Skipped, On Hold, Error, ...) and reason of each employee in a month. Required: Pay Group, Year, Month. Filter: Country. Excel and PDF.',
  })
  @ApiOkResponse({ type: PayrollRunResponseDTOs[T.EMPLOYEE_PAYROLL_STATUS] })
  @ApiBadRequestResponse({ description: MISSING_REQUIRED })
  employeePayrollStatus(
    @Query() dto: PayrollRunReportRequestDTO,
    @Req() req: AuthenticatedRequest,
    @Res({ passthrough: true }) res: Response,
  ) {
    return this.run(T.EMPLOYEE_PAYROLL_STATUS, dto, req, res);
  }

  @Get(T.EMPLOYEE_RECONCILIATION)
  @ApiOperation({
    summary: 'Employee Monthly Reconciliation',
    description:
      'Counts of employees processed in the month and the month before, joiners, exits and exclusions (9 lines). Required: Pay Group, Year, Month.',
  })
  @ApiOkResponse({ type: PayrollRunResponseDTOs[T.EMPLOYEE_RECONCILIATION] })
  @ApiBadRequestResponse({ description: MISSING_REQUIRED })
  employeeReconciliation(
    @Query() dto: PayrollRunReportRequestDTO,
    @Req() req: AuthenticatedRequest,
    @Res({ passthrough: true }) res: Response,
  ) {
    return this.run(T.EMPLOYEE_RECONCILIATION, dto, req, res);
  }

  @Get(T.GRATUITY)
  @ApiOperation({
    summary: 'Gratuity Report',
    description:
      'Gratuity paid in full and final settlements of the month, with years of service, last drawn salary and payment status. Required: Pay Group, Year, Month. Download report (Keka: file only); not schedulable.',
  })
  @ApiOkResponse({ type: PayrollRunResponseDTOs[T.GRATUITY] })
  @ApiBadRequestResponse({ description: MISSING_REQUIRED })
  gratuityReport(
    @Query() dto: PayrollRunReportRequestDTO,
    @Req() req: AuthenticatedRequest,
    @Res({ passthrough: true }) res: Response,
  ) {
    return this.run(T.GRATUITY, dto, req, res);
  }

  @Get(T.GROSS_COMPONENT_RECONCILIATION)
  @ApiOperation({
    summary: 'Gross Component Reconciliation',
    description:
      'Earnings of two months, one row per component (with accounting code), then Gross(A). Required: Pay Group, Year One, Month One, Year Two, Month Two.',
  })
  @ApiOkResponse({ type: PayrollRunResponseDTOs[T.GROSS_COMPONENT_RECONCILIATION] })
  @ApiBadRequestResponse({ description: MISSING_REQUIRED })
  grossReconciliation(
    @Query() dto: PayrollRunReportRequestDTO,
    @Req() req: AuthenticatedRequest,
    @Res({ passthrough: true }) res: Response,
  ) {
    return this.run(T.GROSS_COMPONENT_RECONCILIATION, dto, req, res);
  }

  @Get(T.GROUP_WISE_ACTUALS)
  @ApiOperation({
    summary: 'Group Wise Actuals Summary',
    description:
      'Monthly salary per employee with department, designation, cost center, bank and statutory numbers. Required: Pay Group, Year, Month.',
  })
  @ApiOkResponse({ type: PayrollRunResponseDTOs[T.GROUP_WISE_ACTUALS] })
  @ApiBadRequestResponse({ description: MISSING_REQUIRED })
  groupWiseActuals(
    @Query() dto: PayrollRunReportRequestDTO,
    @Req() req: AuthenticatedRequest,
    @Res({ passthrough: true }) res: Response,
  ) {
    return this.run(T.GROUP_WISE_ACTUALS, dto, req, res);
  }

  @Get(T.HEAD_COUNT)
  @ApiOperation({
    summary: 'Head Count Monthly Report',
    description:
      'Employees processed in the month (New Inclusion / Existing) and those processed last month only (New Exclusion), with TOTAL COUNT, NEW INCLUSIONS and NEW EXCLUSIONS in `summary`. Required: Pay Group, Year, Month.',
  })
  @ApiOkResponse({ type: PayrollRunResponseDTOs[T.HEAD_COUNT] })
  @ApiBadRequestResponse({ description: MISSING_REQUIRED })
  headCount(
    @Query() dto: PayrollRunReportRequestDTO,
    @Req() req: AuthenticatedRequest,
    @Res({ passthrough: true }) res: Response,
  ) {
    return this.run(T.HEAD_COUNT, dto, req, res);
  }

  @Get(T.LEAVE_ENCASHMENT)
  @ApiOperation({
    summary: 'Leave Encashment Report',
    description:
      'Leave encashment paid in full and final settlements finalized in a date range. Required: Pay Group, Date Range (date_preset LAST_7_DAYS / LAST_30_DAYS or from_date + to_date). Download report; not schedulable.',
  })
  @ApiOkResponse({ type: PayrollRunResponseDTOs[T.LEAVE_ENCASHMENT] })
  @ApiBadRequestResponse({ description: MISSING_REQUIRED })
  leaveEncashment(
    @Query() dto: PayrollRunReportRequestDTO,
    @Req() req: AuthenticatedRequest,
    @Res({ passthrough: true }) res: Response,
  ) {
    return this.run(T.LEAVE_ENCASHMENT, dto, req, res);
  }

  @Get(T.MONTHLY_BATCH_PAYMENT)
  @ApiOperation({
    summary: 'Monthly Batch Payment Transfer Report',
    description:
      'Net salary of each employee by payment batch (or Non Batched Employees), payment mode and bank details. Required: Pay Group, Year, Month. Not schedulable.',
  })
  @ApiOkResponse({ type: PayrollRunResponseDTOs[T.MONTHLY_BATCH_PAYMENT] })
  @ApiBadRequestResponse({ description: MISSING_REQUIRED })
  batchPayment(
    @Query() dto: PayrollRunReportRequestDTO,
    @Req() req: AuthenticatedRequest,
    @Res({ passthrough: true }) res: Response,
  ) {
    return this.run(T.MONTHLY_BATCH_PAYMENT, dto, req, res);
  }

  @Get(T.PAY_REGISTER)
  @ApiOperation({
    summary: 'Monthly Component Break Up (Pay Register)',
    description:
      'Pay register of a finalized month: attendance, earnings by component, gross to net. Required: Pay Group, Year, Month. Filter: Country.',
  })
  @ApiOkResponse({ type: PayrollRunResponseDTOs[T.PAY_REGISTER] })
  @ApiBadRequestResponse({ description: MISSING_REQUIRED })
  payRegister(
    @Query() dto: PayrollRunReportRequestDTO,
    @Req() req: AuthenticatedRequest,
    @Res({ passthrough: true }) res: Response,
  ) {
    return this.run(T.PAY_REGISTER, dto, req, res);
  }

  @Get(T.PAY_REGISTER_FINANCIAL)
  @ApiOperation({
    summary: 'Monthly Component Break Up And Financial Details',
    description:
      'Pay register with UAN, payment mode and bank account. Required: Pay Group, Year, Month. Not schedulable.',
  })
  @ApiOkResponse({ type: PayrollRunResponseDTOs[T.PAY_REGISTER_FINANCIAL] })
  @ApiBadRequestResponse({ description: MISSING_REQUIRED })
  payRegisterFinancial(
    @Query() dto: PayrollRunReportRequestDTO,
    @Req() req: AuthenticatedRequest,
    @Res({ passthrough: true }) res: Response,
  ) {
    return this.run(T.PAY_REGISTER_FINANCIAL, dto, req, res);
  }

  @Get(T.MONTHLY_COST)
  @ApiOperation({
    summary: 'Monthly Cost Report',
    description:
      'Pay register with employer contributions, components paid outside gross and total cost. Required: Pay Group, Year, Month.',
  })
  @ApiOkResponse({ type: PayrollRunResponseDTOs[T.MONTHLY_COST] })
  @ApiBadRequestResponse({ description: MISSING_REQUIRED })
  monthlyCost(
    @Query() dto: PayrollRunReportRequestDTO,
    @Req() req: AuthenticatedRequest,
    @Res({ passthrough: true }) res: Response,
  ) {
    return this.run(T.MONTHLY_COST, dto, req, res);
  }

  @Get(T.ONE_TIME_DEDUCTIONS)
  @ApiOperation({
    summary: 'Monthly One Time Deduction Report',
    description:
      'One-time deductions paid in a finalized month with name, amount and comment. Required: Pay Group, Year, Month.',
  })
  @ApiOkResponse({ type: PayrollRunResponseDTOs[T.ONE_TIME_DEDUCTIONS] })
  @ApiBadRequestResponse({ description: MISSING_REQUIRED })
  oneTimeDeductions(
    @Query() dto: PayrollRunReportRequestDTO,
    @Req() req: AuthenticatedRequest,
    @Res({ passthrough: true }) res: Response,
  ) {
    return this.run(T.ONE_TIME_DEDUCTIONS, dto, req, res);
  }

  @Get(T.ONE_TIME_PAYMENTS)
  @ApiOperation({
    summary: 'One Time Payment Report',
    description:
      'One-time payments paid in a finalized month with name, amount and comment. Required: Pay Group, Year, Month.',
  })
  @ApiOkResponse({ type: PayrollRunResponseDTOs[T.ONE_TIME_PAYMENTS] })
  @ApiBadRequestResponse({ description: MISSING_REQUIRED })
  oneTimePayments(
    @Query() dto: PayrollRunReportRequestDTO,
    @Req() req: AuthenticatedRequest,
    @Res({ passthrough: true }) res: Response,
  ) {
    return this.run(T.ONE_TIME_PAYMENTS, dto, req, res);
  }

  @Get(T.OVERTIME_PAYMENTS)
  @ApiOperation({
    summary: 'Overtime Payment Report',
    description:
      'Overtime paid in a finalized month: hours, calculated and adjusted amount, total. Required: Pay Group, Year, Month.',
  })
  @ApiOkResponse({ type: PayrollRunResponseDTOs[T.OVERTIME_PAYMENTS] })
  @ApiBadRequestResponse({ description: MISSING_REQUIRED })
  overtimePayments(
    @Query() dto: PayrollRunReportRequestDTO,
    @Req() req: AuthenticatedRequest,
    @Res({ passthrough: true }) res: Response,
  ) {
    return this.run(T.OVERTIME_PAYMENTS, dto, req, res);
  }

  @Get(T.JOURNAL_VOUCHER)
  @ApiOperation({
    summary: 'Salary Journal Voucher Report',
    description:
      'Earnings, contributions, employer contributions, deductions, other components and net pay of the month by component, with accounting codes. Required: Pay Group, Year, Month.',
  })
  @ApiOkResponse({ type: PayrollRunResponseDTOs[T.JOURNAL_VOUCHER] })
  @ApiBadRequestResponse({ description: MISSING_REQUIRED })
  journalVoucher(
    @Query() dto: PayrollRunReportRequestDTO,
    @Req() req: AuthenticatedRequest,
    @Res({ passthrough: true }) res: Response,
  ) {
    return this.run(T.JOURNAL_VOUCHER, dto, req, res);
  }

  @Get(T.EXITS_PAYROLL_STATUS)
  @ApiOperation({
    summary: 'Exits Payroll Status',
    description:
      'Employees whose last working day is in the month, with their payroll status. Required: Pay Group, Year, Month. Excel and PDF.',
  })
  @ApiOkResponse({ type: PayrollRunResponseDTOs[T.EXITS_PAYROLL_STATUS] })
  @ApiBadRequestResponse({ description: MISSING_REQUIRED })
  exitsPayrollStatus(
    @Query() dto: PayrollRunReportRequestDTO,
    @Req() req: AuthenticatedRequest,
    @Res({ passthrough: true }) res: Response,
  ) {
    return this.run(T.EXITS_PAYROLL_STATUS, dto, req, res);
  }

  @Get(T.NEW_JOINEES_PAYROLL_STATUS)
  @ApiOperation({
    summary: 'New Joinee Payroll Status',
    description:
      'Employees who joined in the month, with their payroll status. Required: Pay Group, Year, Month. Excel and PDF.',
  })
  @ApiOkResponse({ type: PayrollRunResponseDTOs[T.NEW_JOINEES_PAYROLL_STATUS] })
  @ApiBadRequestResponse({ description: MISSING_REQUIRED })
  newJoineesPayrollStatus(
    @Query() dto: PayrollRunReportRequestDTO,
    @Req() req: AuthenticatedRequest,
    @Res({ passthrough: true }) res: Response,
  ) {
    return this.run(T.NEW_JOINEES_PAYROLL_STATUS, dto, req, res);
  }

  @Get(T.SHIFT_ALLOWANCE_PAYMENTS)
  @ApiOperation({
    summary: 'Shift Allowance Payment Report',
    description:
      'Shift allowance adjustments of a finalized month (HRMS does not calculate shift allowance, so Calculated Amount is 0). Required: Pay Group, Year, Month.',
  })
  @ApiOkResponse({ type: PayrollRunResponseDTOs[T.SHIFT_ALLOWANCE_PAYMENTS] })
  @ApiBadRequestResponse({ description: MISSING_REQUIRED })
  shiftAllowancePayments(
    @Query() dto: PayrollRunReportRequestDTO,
    @Req() req: AuthenticatedRequest,
    @Res({ passthrough: true }) res: Response,
  ) {
    return this.run(T.SHIFT_ALLOWANCE_PAYMENTS, dto, req, res);
  }

  private run(
    type: PayrollRunReportType,
    dto: PayrollRunReportRequestDTO,
    req: AuthenticatedRequest,
    res: Response,
  ) {
    res.locals.message = FOUND;
    return this.reports.run(type, req.user!.company_id, dto);
  }
}
