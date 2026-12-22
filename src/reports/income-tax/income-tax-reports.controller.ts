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
  PayrollRunCatalogResponseDTO,
  PayrollRunFilterOptionsResponseDTO,
  PayrollRunReportRequestDTO,
} from '../payroll-run/dto/payroll-run-report.dto';
import {
  INCOME_TAX_REPORT_PERMISSION,
  IncomeTaxReportType,
  PayrollAuditReportType,
} from './dto/income-tax-report.dto';
import { IncomeTaxResponseDTOs } from './dto/income-tax-report.responses';
import { IncomeTaxReportService, PayrollAuditReportService } from './income-tax-report.service';

const FOUND = 'Record successfully found.';
const MISSING_REQUIRED =
  'A required filter is missing ("Please select Pay Group, Financial Year and click run to view the report").';
const T = IncomeTaxReportType;
const UNAVAILABLE_TYPES = [T.TAX_ON_LOAN_PERQUISITE, T.TAX_ON_PERK, T.TAX_SURGE];

/**
 * Income tax report catalog, filter options and runs (paginated JSON).
 * Columns, downloads (in-progress + notification), saved views and schedules
 * are served by the platform controller under the same path.
 */
@ApiTags('reports >> income tax')
@ApiBearerAuth(JWT_AUTH_NAME)
@Controller('reports/income-tax')
@UseGuards(JwtAuthGuard, PermissionGuard)
@RequirePermissions(INCOME_TAX_REPORT_PERMISSION)
@UsePipes(new ValidationPipe({ transform: true, whitelist: true, forbidNonWhitelisted: true }))
@ApiForbiddenResponse({ description: 'Missing the PAYROLL PAYROLL_REPORTS permission.' })
@ApiBadRequestResponse({ description: MISSING_REQUIRED })
export class IncomeTaxReportsController {
  constructor(private readonly reports: IncomeTaxReportService) {}

  @Get()
  @ApiOperation({
    summary: 'Income tax reports catalog',
    description:
      'The income tax reports with their filters, required filters, columns and formats, and whether HRMS has data for them (`available`).',
  })
  @ApiOkResponse({ type: PayrollRunCatalogResponseDTO })
  catalog(@Query() dto: PayrollReportCatalogRequestDTO, @Res({ passthrough: true }) res: Response) {
    res.locals.message = FOUND;
    return this.reports.catalog(dto);
  }

  @Get('filters')
  @ApiOperation({
    summary: 'Income tax report filter options',
    description:
      'Dropdown options: pay groups, financial years, finalized payroll months, proof submission statuses (`proofSubmissionStatuses`) and the org dimensions.',
  })
  @ApiOkResponse({ type: PayrollRunFilterOptionsResponseDTO })
  filters(@Req() req: AuthenticatedRequest, @Res({ passthrough: true }) res: Response) {
    res.locals.message = FOUND;
    return this.reports.filterOptions(req.user!.company_id);
  }

  @Get(UNAVAILABLE_TYPES)
  @ApiOperation({
    summary: 'Income tax reports without HRMS data (loan perquisite, perk tax, tax surge)',
    description:
      'Listed in the catalog with available=false. Running them returns 501 with the reason until HRMS records the data.',
  })
  @ApiNotImplementedResponse({ description: 'HRMS has no data for this report yet.' })
  unavailable(@Req() req: AuthenticatedRequest) {
    return this.reports.assertAvailable(req.path.split('/').filter(Boolean).pop()!);
  }

  @Get(T.ANNUAL_HRA)
  @ApiOperation({
    summary: 'Annual HRA Reports',
    description:
      'Per employee, HRA exempt under section 10(13A) in the financial year (old regime), as the HRMS tax engine works it out from rent declarations and the HRA / basic paid. Required: Pay Group, Financial Year.',
  })
  @ApiOkResponse({ type: IncomeTaxResponseDTOs[T.ANNUAL_HRA] })
  annualHra(
    @Query() dto: PayrollRunReportRequestDTO,
    @Req() req: AuthenticatedRequest,
    @Res({ passthrough: true }) res: Response,
  ) {
    return this.run(T.ANNUAL_HRA, dto, req, res);
  }
  @Get(T.ANNUAL_TAX_DETAILED)
  @ApiOperation({
    summary: 'Annual Income Tax Detailed Report',
    description:
      'Annual salary by component, exemptions, taxable income, tax liability, tax paid and payable for the financial year. Required: Pay Group, Financial Year.',
  })
  @ApiOkResponse({ type: IncomeTaxResponseDTOs[T.ANNUAL_TAX_DETAILED] })
  annualTaxDetailed(
    @Query() dto: PayrollRunReportRequestDTO,
    @Req() req: AuthenticatedRequest,
    @Res({ passthrough: true }) res: Response,
  ) {
    return this.run(T.ANNUAL_TAX_DETAILED, dto, req, res);
  }
  @Get(T.ANNUAL_TAX)
  @ApiOperation({
    summary: 'Annual Income Tax Report',
    description:
      'Actual and projected salary, exemptions, deductions, taxable income, tax liability, tax paid and payable for the financial year (HRMS payroll tax computation). Required: Pay Group, Financial Year.',
  })
  @ApiOkResponse({ type: IncomeTaxResponseDTOs[T.ANNUAL_TAX] })
  annualTax(
    @Query() dto: PayrollRunReportRequestDTO,
    @Req() req: AuthenticatedRequest,
    @Res({ passthrough: true }) res: Response,
  ) {
    return this.run(T.ANNUAL_TAX, dto, req, res);
  }
  @Get(T.DECLARATION_BREAKUP)
  @ApiOperation({
    summary: 'Investment Declaration Breakup Report',
    description:
      'Annual components with requested, pending, rejected and approved declarations and TDS / TCS on other income. Required: Pay Group, Financial Year.',
  })
  @ApiOkResponse({ type: IncomeTaxResponseDTOs[T.DECLARATION_BREAKUP] })
  declarationBreakup(
    @Query() dto: PayrollRunReportRequestDTO,
    @Req() req: AuthenticatedRequest,
    @Res({ passthrough: true }) res: Response,
  ) {
    return this.run(T.DECLARATION_BREAKUP, dto, req, res);
  }
  @Get(T.DECLARATION_DETAILED)
  @ApiOperation({
    summary: 'Investment Declaration Detailed Report',
    description:
      'Requested and approved declarations with the section-wise details. Required: Pay Group, Financial Year.',
  })
  @ApiOkResponse({ type: IncomeTaxResponseDTOs[T.DECLARATION_DETAILED] })
  declarationDetailed(
    @Query() dto: PayrollRunReportRequestDTO,
    @Req() req: AuthenticatedRequest,
    @Res({ passthrough: true }) res: Response,
  ) {
    return this.run(T.DECLARATION_DETAILED, dto, req, res);
  }
  @Get(T.DECLARATION_SUMMARY)
  @ApiOperation({
    summary: 'Investment Declaration Summary Report',
    description:
      'Requested, approved, rejected and pending declarations and the number of proof documents. Required: Pay Group, Financial Year.',
  })
  @ApiOkResponse({ type: IncomeTaxResponseDTOs[T.DECLARATION_SUMMARY] })
  declarationSummary(
    @Query() dto: PayrollRunReportRequestDTO,
    @Req() req: AuthenticatedRequest,
    @Res({ passthrough: true }) res: Response,
  ) {
    return this.run(T.DECLARATION_SUMMARY, dto, req, res);
  }
  @Get(T.LENDER_DETAILS)
  @ApiOperation({
    summary: 'Lender Details Report',
    description:
      'Home loan lenders (name, PAN, purpose) from the owned-house declarations. Required: Pay Group, Financial Year.',
  })
  @ApiOkResponse({ type: IncomeTaxResponseDTOs[T.LENDER_DETAILS] })
  lenderDetails(
    @Query() dto: PayrollRunReportRequestDTO,
    @Req() req: AuthenticatedRequest,
    @Res({ passthrough: true }) res: Response,
  ) {
    return this.run(T.LENDER_DETAILS, dto, req, res);
  }
  @Get(T.MONTHLY_TAX_STATEMENT)
  @ApiOperation({
    summary: 'Monthly Income Tax Statement',
    description:
      'Income tax withheld in a finalized payroll month, split into raw tax, surcharge and cess, with TOTAL tiles in `summary`. Required: Pay Group, Year, Month.',
  })
  @ApiOkResponse({ type: IncomeTaxResponseDTOs[T.MONTHLY_TAX_STATEMENT] })
  monthlyTaxStatement(
    @Query() dto: PayrollRunReportRequestDTO,
    @Req() req: AuthenticatedRequest,
    @Res({ passthrough: true }) res: Response,
  ) {
    return this.run(T.MONTHLY_TAX_STATEMENT, dto, req, res);
  }
  @Get(T.PREVIOUS_EMPLOYMENT)
  @ApiOperation({
    summary: 'Previous Employment Report',
    description:
      'Previous employer income per month (optionally one Year / Month). Required: Pay Group, Financial Year.',
  })
  @ApiOkResponse({ type: IncomeTaxResponseDTOs[T.PREVIOUS_EMPLOYMENT] })
  previousEmployment(
    @Query() dto: PayrollRunReportRequestDTO,
    @Req() req: AuthenticatedRequest,
    @Res({ passthrough: true }) res: Response,
  ) {
    return this.run(T.PREVIOUS_EMPLOYMENT, dto, req, res);
  }
  @Get(T.PROOF_SUBMISSION)
  @ApiOperation({
    summary: 'Proof Submission Report',
    description:
      'Declarations made (pending or approved), proofs required and submitted, and the proof submission status (filter: proof_submission_status). Required: Pay Group, Financial Year.',
  })
  @ApiOkResponse({ type: IncomeTaxResponseDTOs[T.PROOF_SUBMISSION] })
  proofSubmission(
    @Query() dto: PayrollRunReportRequestDTO,
    @Req() req: AuthenticatedRequest,
    @Res({ passthrough: true }) res: Response,
  ) {
    return this.run(T.PROOF_SUBMISSION, dto, req, res);
  }
  @Get(T.RENT_LANDLORD)
  @ApiOperation({
    summary: 'Rent Paid & Landlord Details',
    description:
      'Rented houses: period, address, rent paid, landlords, landlord PAN and signed declaration. Required: Pay Group, Financial Year.',
  })
  @ApiOkResponse({ type: IncomeTaxResponseDTOs[T.RENT_LANDLORD] })
  rentLandlord(
    @Query() dto: PayrollRunReportRequestDTO,
    @Req() req: AuthenticatedRequest,
    @Res({ passthrough: true }) res: Response,
  ) {
    return this.run(T.RENT_LANDLORD, dto, req, res);
  }
  @Get(T.TDS_OVERRIDES)
  @ApiOperation({
    summary: 'TDS Overrides',
    description:
      'TDS overrides of the financial year with the month gross salary, regular TDS, override amount, range and comment. Required: Pay Group, Financial Year.',
  })
  @ApiOkResponse({ type: IncomeTaxResponseDTOs[T.TDS_OVERRIDES] })
  tdsOverrides(
    @Query() dto: PayrollRunReportRequestDTO,
    @Req() req: AuthenticatedRequest,
    @Res({ passthrough: true }) res: Response,
  ) {
    return this.run(T.TDS_OVERRIDES, dto, req, res);
  }

  private run(
    type: IncomeTaxReportType,
    dto: PayrollRunReportRequestDTO,
    req: AuthenticatedRequest,
    res: Response,
  ) {
    res.locals.message = FOUND;
    return this.reports.run(type, req.user!.company_id, dto);
  }
}

/** Audit Reports: Employee Finance Audit Report. */
@ApiTags('reports >> payroll audit')
@ApiBearerAuth(JWT_AUTH_NAME)
@Controller('reports/payroll-audit')
@UseGuards(JwtAuthGuard, PermissionGuard)
@RequirePermissions(INCOME_TAX_REPORT_PERMISSION)
@UsePipes(new ValidationPipe({ transform: true, whitelist: true, forbidNonWhitelisted: true }))
@ApiForbiddenResponse({ description: 'Missing the PAYROLL PAYROLL_REPORTS permission.' })
export class PayrollAuditReportsController {
  constructor(private readonly reports: PayrollAuditReportService) {}

  @Get()
  @ApiOperation({ summary: 'Audit reports catalog' })
  @ApiOkResponse({ type: PayrollRunCatalogResponseDTO })
  catalog(@Query() dto: PayrollReportCatalogRequestDTO, @Res({ passthrough: true }) res: Response) {
    res.locals.message = FOUND;
    return this.reports.catalog(dto);
  }

  @Get('filters')
  @ApiOperation({
    summary: 'Audit report filter options',
    description: 'Legal entities (`legalEntities`) and date range presets (`datePresets`).',
  })
  filters(@Req() req: AuthenticatedRequest, @Res({ passthrough: true }) res: Response) {
    res.locals.message = FOUND;
    return this.reports.auditFilterOptions(req.user!.company_id);
  }

  @Get(PayrollAuditReportType.EMPLOYEE_FINANCE_AUDIT)
  @ApiOperation({
    summary: 'Employee Finance Audit Report',
    description:
      "Every change to employees' payment, statutory and identity information in the date range, one row per changed field. Keka only downloads it (POST …/employee-finance-audit-report/exports); it also runs here as JSON. Required: legal_entity_ids, date_preset or from_date / to_date.",
  })
  @ApiOkResponse({ type: IncomeTaxResponseDTOs[PayrollAuditReportType.EMPLOYEE_FINANCE_AUDIT] })
  @ApiBadRequestResponse({
    description: 'Please select Legal entity, Date Range and click Run to download the report',
  })
  financeAudit(
    @Query() dto: PayrollRunReportRequestDTO,
    @Req() req: AuthenticatedRequest,
    @Res({ passthrough: true }) res: Response,
  ) {
    res.locals.message = FOUND;
    return this.reports.run(
      PayrollAuditReportType.EMPLOYEE_FINANCE_AUDIT,
      req.user!.company_id,
      dto,
    );
  }
}
