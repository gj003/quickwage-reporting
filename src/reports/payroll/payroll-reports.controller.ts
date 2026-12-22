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
import {
  BonusStatusResponseDTO,
  CurrentCtcResponseDTO,
  CurrentRegularSalaryResponseDTO,
  CurrentSalaryStructureResponseDTO,
  CurrentSalaryWithBonusResponseDTO,
  EmployeeBankDetailsResponseDTO,
  EmployeeCtcResponseDTO,
  FinancialInformationResponseDTO,
  PAYROLL_REPORT_PERMISSION,
  PaygroupConfiguredCtcResponseDTO,
  PayrollReportCatalogRequestDTO,
  PayrollReportCatalogResponseDTO,
  PayrollReportFilterOptionsResponseDTO,
  PayrollReportRequestDTO,
  PayrollReportType,
  PerksInformationResponseDTO,
  SalaryRevisionResponseDTO,
} from './dto/payroll-report.dto';
import { PayrollReportService } from './payroll-report.service';

const FOUND = 'Record successfully found.';
const MISSING_REQUIRED = 'A required filter is missing ("Please select … and click run").';
const ORG =
  'Employment Status, Job Title, Cost Center, Business Unit, Department, Location, search, column_filters';

const UNAVAILABLE_TYPES = [
  PayrollReportType.AIR_TICKET_BOOKING_HISTORY,
  PayrollReportType.AIR_TICKET_REQUEST_REPORT,
  PayrollReportType.BONUS_REVISION_REPORT,
  PayrollReportType.LEAVE_ADVANCE_LIABILITY_REPORT,
];

/**
 * Payroll report catalog, filter options and runs (paginated JSON). Columns,
 * downloads (in-progress + notification), saved views and schedules are served
 * by the platform controller under the same path (see payroll-reports.module.ts).
 */
@ApiTags('reports >> payroll')
@ApiBearerAuth(JWT_AUTH_NAME)
@Controller('reports/payroll')
@UseGuards(JwtAuthGuard, PermissionGuard)
@RequirePermissions(PAYROLL_REPORT_PERMISSION)
@UsePipes(new ValidationPipe({ transform: true, whitelist: true, forbidNonWhitelisted: true }))
@ApiForbiddenResponse({ description: 'Missing the PAYROLL PAYROLL_REPORTS permission.' })
export class PayrollReportsController {
  constructor(private readonly reports: PayrollReportService) {}

  @Get()
  @ApiOperation({
    summary: 'Payroll reports catalog',
    description:
      'Lists the payroll reports with their filters, required filters, columns, download formats, whether each can be scheduled, and whether HRMS has data for it (`available`).',
  })
  @ApiOkResponse({ type: PayrollReportCatalogResponseDTO })
  catalog(@Query() dto: PayrollReportCatalogRequestDTO, @Res({ passthrough: true }) res: Response) {
    res.locals.message = FOUND;
    return this.reports.catalog(dto);
  }

  @Get('filters')
  @ApiOperation({
    summary: 'Payroll report filter options',
    description:
      'Dropdown options: countries, currencies, pay groups, date presets, financial years, remuneration types, frequencies, employment statuses, job titles, cost centers, business units, departments and locations.',
  })
  @ApiOkResponse({ type: PayrollReportFilterOptionsResponseDTO })
  filters(@Req() req: AuthenticatedRequest, @Res({ passthrough: true }) res: Response) {
    res.locals.message = FOUND;
    return this.reports.filterOptions(req.user!.company_id);
  }

  @Get(UNAVAILABLE_TYPES)
  @ApiOperation({
    summary: 'Payroll reports without HRMS data (air tickets, bonus revisions, leave advance)',
    description:
      'Listed in the catalog with available=false. Running them returns 501 with the reason until HRMS records the data.',
  })
  @ApiNotImplementedResponse({ description: 'HRMS has no data for this report yet.' })
  unavailable(@Req() req: AuthenticatedRequest) {
    const type = req.path.split('/').filter(Boolean).pop() as PayrollReportType;
    return this.reports.assertAvailable(type);
  }

  // --- run reports (paginated JSON) -------------------------------------------------

  @Get(PayrollReportType.BONUS_STATUS_REPORT)
  @ApiOperation({
    summary: 'Bonus Status Report',
    description: `Bonuses with payable/paid amount and status, by payout date. Required: Pay Group, Date Range (date_preset or from_date + to_date). Filters: Country, ${ORG}.`,
  })
  @ApiOkResponse({ type: BonusStatusResponseDTO })
  @ApiBadRequestResponse({ description: MISSING_REQUIRED })
  bonusStatusReport(
    @Query() dto: PayrollReportRequestDTO,
    @Req() req: AuthenticatedRequest,
    @Res({ passthrough: true }) res: Response,
  ) {
    return this.run(PayrollReportType.BONUS_STATUS_REPORT, dto, req, res);
  }

  @Get(PayrollReportType.CURRENT_CTC)
  @ApiOperation({
    summary: 'Current CTC',
    description: `Current CTC: regular salary, bonuses due this financial year (one column per bonus type), perks and each salary component. Filters: Currency, Pay Group, Remuneration Type, ${ORG}.`,
  })
  @ApiOkResponse({ type: CurrentCtcResponseDTO })
  @ApiBadRequestResponse({ description: MISSING_REQUIRED })
  currentCtc(
    @Query() dto: PayrollReportRequestDTO,
    @Req() req: AuthenticatedRequest,
    @Res({ passthrough: true }) res: Response,
  ) {
    return this.run(PayrollReportType.CURRENT_CTC, dto, req, res);
  }

  @Get(PayrollReportType.CURRENT_REGULAR_SALARY)
  @ApiOperation({
    summary: 'Current Regular Salary',
    description: `Regular salary with salary structure name and effective date. Filters: Currency, Pay Group, Remuneration Type, ${ORG}.`,
  })
  @ApiOkResponse({ type: CurrentRegularSalaryResponseDTO })
  @ApiBadRequestResponse({ description: MISSING_REQUIRED })
  currentRegularSalary(
    @Query() dto: PayrollReportRequestDTO,
    @Req() req: AuthenticatedRequest,
    @Res({ passthrough: true }) res: Response,
  ) {
    return this.run(PayrollReportType.CURRENT_REGULAR_SALARY, dto, req, res);
  }

  @Get(PayrollReportType.CURRENT_SALARY_STRUCTURE)
  @ApiOperation({
    summary: 'Current Salary Structure',
    description: `Salary breakup by component with Total and Net Pay, per year or month. Required: Pay Group, Remuneration Type, Frequency. Filters: Country, ${ORG}.`,
  })
  @ApiOkResponse({ type: CurrentSalaryStructureResponseDTO })
  @ApiBadRequestResponse({ description: MISSING_REQUIRED })
  currentSalaryStructure(
    @Query() dto: PayrollReportRequestDTO,
    @Req() req: AuthenticatedRequest,
    @Res({ passthrough: true }) res: Response,
  ) {
    return this.run(PayrollReportType.CURRENT_SALARY_STRUCTURE, dto, req, res);
  }

  @Get(PayrollReportType.CURRENT_SALARY_STRUCTURE_WITH_BONUS)
  @ApiOperation({
    summary: 'Current Salary Structure with Bonus',
    description: `Salary breakup by component plus bonuses. Filters: Currency, Pay Group, Remuneration Type, ${ORG}.`,
  })
  @ApiOkResponse({ type: CurrentSalaryWithBonusResponseDTO })
  @ApiBadRequestResponse({ description: MISSING_REQUIRED })
  currentSalaryStructureWithBonus(
    @Query() dto: PayrollReportRequestDTO,
    @Req() req: AuthenticatedRequest,
    @Res({ passthrough: true }) res: Response,
  ) {
    return this.run(PayrollReportType.CURRENT_SALARY_STRUCTURE_WITH_BONUS, dto, req, res);
  }

  @Get(PayrollReportType.EMPLOYEE_CTC_REPORT)
  @ApiOperation({
    summary: 'Employee CTC Report',
    description: `CTC revisions effective in the date range, with version and component breakup. Required: Pay Group, Date Range, Remuneration Type. Filters: ${ORG}. Not schedulable.`,
  })
  @ApiOkResponse({ type: EmployeeCtcResponseDTO })
  @ApiBadRequestResponse({ description: MISSING_REQUIRED })
  employeeCtcReport(
    @Query() dto: PayrollReportRequestDTO,
    @Req() req: AuthenticatedRequest,
    @Res({ passthrough: true }) res: Response,
  ) {
    return this.run(PayrollReportType.EMPLOYEE_CTC_REPORT, dto, req, res);
  }

  @Get(PayrollReportType.FINANCIAL_INFORMATION)
  @ApiOperation({
    summary: 'Financial Information',
    description: `Bank, PAN, Aadhaar (masked), PF, ESI and PT details of employees on payroll. Filters: Currency, Pay Group, ${ORG}.`,
  })
  @ApiOkResponse({ type: FinancialInformationResponseDTO })
  @ApiBadRequestResponse({ description: MISSING_REQUIRED })
  financialInformation(
    @Query() dto: PayrollReportRequestDTO,
    @Req() req: AuthenticatedRequest,
    @Res({ passthrough: true }) res: Response,
  ) {
    return this.run(PayrollReportType.FINANCIAL_INFORMATION, dto, req, res);
  }

  @Get(PayrollReportType.PAYGROUP_CONFIGURATION_BASED_CTC)
  @ApiOperation({
    summary: 'Paygroup Configuration Based CTC',
    description: `Annual CTC split into Part of CTC (A) and Outside CTC (B) components as configured on each pay group. Filters: Currency, Pay Group, Remuneration Type, ${ORG}. Not schedulable.`,
  })
  @ApiOkResponse({ type: PaygroupConfiguredCtcResponseDTO })
  @ApiBadRequestResponse({ description: MISSING_REQUIRED })
  paygroupConfigurationBasedCtc(
    @Query() dto: PayrollReportRequestDTO,
    @Req() req: AuthenticatedRequest,
    @Res({ passthrough: true }) res: Response,
  ) {
    return this.run(PayrollReportType.PAYGROUP_CONFIGURATION_BASED_CTC, dto, req, res);
  }

  @Get(PayrollReportType.PERKS_INFORMATION)
  @ApiOperation({
    summary: 'Perks Information',
    description: `Perquisites effective in the financial year. Required: Pay Group, Financial Year. Filters: ${ORG}.`,
  })
  @ApiOkResponse({ type: PerksInformationResponseDTO })
  @ApiBadRequestResponse({ description: MISSING_REQUIRED })
  perksInformation(
    @Query() dto: PayrollReportRequestDTO,
    @Req() req: AuthenticatedRequest,
    @Res({ passthrough: true }) res: Response,
  ) {
    return this.run(PayrollReportType.PERKS_INFORMATION, dto, req, res);
  }

  @Get(PayrollReportType.SALARY_REVISION_REPORT)
  @ApiOperation({
    summary: 'Salary Revision Report',
    description: `Salary revisions effective in the date range, with previous/revised CTC and regular salary, change % and amount. Required: Pay Group, Date Range. Filters: ${ORG}.`,
  })
  @ApiOkResponse({ type: SalaryRevisionResponseDTO })
  @ApiBadRequestResponse({ description: MISSING_REQUIRED })
  salaryRevisionReport(
    @Query() dto: PayrollReportRequestDTO,
    @Req() req: AuthenticatedRequest,
    @Res({ passthrough: true }) res: Response,
  ) {
    return this.run(PayrollReportType.SALARY_REVISION_REPORT, dto, req, res);
  }

  @Get(PayrollReportType.EMPLOYEE_BANK_DETAILS_REPORT)
  @ApiOperation({
    summary: 'Employee Bank Details Report',
    description:
      'Salary payment mode and bank account of every employee with bank details. Filters: search, column_filters. Download only (not schedulable).',
  })
  @ApiOkResponse({ type: EmployeeBankDetailsResponseDTO })
  @ApiBadRequestResponse({ description: MISSING_REQUIRED })
  employeeBankDetailsReport(
    @Query() dto: PayrollReportRequestDTO,
    @Req() req: AuthenticatedRequest,
    @Res({ passthrough: true }) res: Response,
  ) {
    return this.run(PayrollReportType.EMPLOYEE_BANK_DETAILS_REPORT, dto, req, res);
  }

  private run(
    type: PayrollReportType,
    dto: PayrollReportRequestDTO,
    req: AuthenticatedRequest,
    res: Response,
  ) {
    res.locals.message = FOUND;
    return this.reports.run(type, req.user!.company_id, dto);
  }
}
