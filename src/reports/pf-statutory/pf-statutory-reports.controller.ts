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
  PF_STATUTORY_REPORT_PERMISSION,
  PfStatutoryReportType,
} from './dto/pf-statutory-report.dto';
import { PfStatutoryResponseDTOs } from './dto/pf-statutory-report.responses';
import { PfStatutoryReportService } from './pf-statutory-report.service';

const FOUND = 'Record successfully found.';
const MISSING_REQUIRED =
  'A required filter is missing ("Please select Pay Group, Year, Month, PF Establishment ID and click run to view the report").';
const T = PfStatutoryReportType;

/**
 * PF statutory form catalog, filter options and runs (paginated JSON).
 * Columns, downloads (in-progress + notification), saved views and schedules
 * are served by the platform controller under the same path.
 */
@ApiTags('reports >> pf statutory forms')
@ApiBearerAuth(JWT_AUTH_NAME)
@Controller('reports/pf-statutory')
@UseGuards(JwtAuthGuard, PermissionGuard)
@RequirePermissions(PF_STATUTORY_REPORT_PERMISSION)
@UsePipes(new ValidationPipe({ transform: true, whitelist: true, forbidNonWhitelisted: true }))
@ApiForbiddenResponse({ description: 'Missing the PAYROLL PAYROLL_REPORTS permission.' })
@ApiBadRequestResponse({ description: MISSING_REQUIRED })
export class PfStatutoryReportsController {
  constructor(private readonly reports: PfStatutoryReportService) {}

  @Get()
  @ApiOperation({
    summary: 'PF statutory forms catalog',
    description:
      'The PF statutory forms with their filters, required filters, columns, formats (xlsx, pdf, txt), output (view: a grid; download: a form file in Keka) and whether they can be scheduled.',
  })
  @ApiOkResponse({ type: PayrollRunCatalogResponseDTO })
  catalog(@Query() dto: PayrollReportCatalogRequestDTO, @Res({ passthrough: true }) res: Response) {
    res.locals.message = FOUND;
    return this.reports.catalog(dto);
  }

  @Get('filters')
  @ApiOperation({
    summary: 'PF statutory form filter options',
    description:
      'Dropdown options: pay groups, finalized payroll months, financial years, PF establishments (`pfEstablishments`, with their pay groups), ECR file types (`ecrFileTypes`), ECR tabs (`payrollTabs`), date presets (7 / 14 / 30 days, custom) and the org dimensions.',
  })
  @ApiOkResponse({ type: PayrollRunFilterOptionsResponseDTO })
  filters(@Req() req: AuthenticatedRequest, @Res({ passthrough: true }) res: Response) {
    res.locals.message = FOUND;
    return this.reports.filterOptions(req.user!.company_id);
  }

  @Get(T.AADHAAR_SUBMISSION)
  @ApiOperation({
    summary: 'Aadhar (UIDAI) Submission Form',
    description:
      'Per PF member paid in the month: PF number, Aadhaar enrolment number, name and number as on the Aadhaar card, bank account and IFSC. A file in Keka (PDF); also JSON here. Required: Pay Group, Year, Month, PF Establishment ID.',
  })
  @ApiOkResponse({ type: PfStatutoryResponseDTOs[T.AADHAAR_SUBMISSION] })
  aadhaarSubmission(
    @Query() dto: PayrollRunReportRequestDTO,
    @Req() req: AuthenticatedRequest,
    @Res({ passthrough: true }) res: Response,
  ) {
    return this.run(T.AADHAAR_SUBMISSION, dto, req, res);
  }

  @Get(T.ADMIN_CHARGES)
  @ApiOperation({
    summary: 'PF Admin Charges Report',
    description:
      'Per PF member: EDLIS (A/C 21), EDLI admin (A/C 22), EPF admin (A/C 2) charges and their total, for the month and on its arrears. Required: Pay Group, Year, Month, PF Establishment ID.',
  })
  @ApiOkResponse({ type: PfStatutoryResponseDTOs[T.ADMIN_CHARGES] })
  adminCharges(
    @Query() dto: PayrollRunReportRequestDTO,
    @Req() req: AuthenticatedRequest,
    @Res({ passthrough: true }) res: Response,
  ) {
    return this.run(T.ADMIN_CHARGES, dto, req, res);
  }

  @Get(T.ARREAR)
  @ApiOperation({
    summary: 'PF Arrear Report',
    description:
      'Members paid LOP reversal arrears in the month: arrear pay days and the employee / employer PF on the arrears. Required: Pay Group, Year, Month, PF Establishment ID.',
  })
  @ApiOkResponse({ type: PfStatutoryResponseDTOs[T.ARREAR] })
  arrear(
    @Query() dto: PayrollRunReportRequestDTO,
    @Req() req: AuthenticatedRequest,
    @Res({ passthrough: true }) res: Response,
  ) {
    return this.run(T.ARREAR, dto, req, res);
  }

  @Get(T.FORM_6A)
  @ApiOperation({
    summary: 'PF Contribution card - Form 6A',
    description:
      'Per member, April of the financial year to the selected month: wages, worker EPF, EPF difference (employer EPF), pension fund. A file in Keka (PDF). Required: Pay Group, Year, Month, PF Establishment ID.',
  })
  @ApiOkResponse({ type: PfStatutoryResponseDTOs[T.FORM_6A] })
  form6A(
    @Query() dto: PayrollRunReportRequestDTO,
    @Req() req: AuthenticatedRequest,
    @Res({ passthrough: true }) res: Response,
  ) {
    return this.run(T.FORM_6A, dto, req, res);
  }

  @Get(T.FORM_3A)
  @ApiOperation({
    summary: 'PF Employee wise contribution - Form 3A',
    description:
      'Per member and month of the financial year: wages, member EPF, employer EPF, pension fund, non-contributory days. A file in Keka (PDF). Required: Pay Group, Financial Year, PF Establishment ID.',
  })
  @ApiOkResponse({ type: PfStatutoryResponseDTOs[T.FORM_3A] })
  form3A(
    @Query() dto: PayrollRunReportRequestDTO,
    @Req() req: AuthenticatedRequest,
    @Res({ passthrough: true }) res: Response,
  ) {
    return this.run(T.FORM_3A, dto, req, res);
  }

  @Get(T.EXIT_BULK_UPLOAD)
  @ApiOperation({
    summary: 'PF Exit Employees bulk upload form',
    description:
      'Approved exits with their last working day in the Exit Date range: UAN, exit date and EPFO exit reason code. Download as Excel or the #~# text file. Required: Exit Date (date_preset or from_date/to_date), Pay Group.',
  })
  @ApiOkResponse({ type: PfStatutoryResponseDTOs[T.EXIT_BULK_UPLOAD] })
  exitBulkUpload(
    @Query() dto: PayrollRunReportRequestDTO,
    @Req() req: AuthenticatedRequest,
    @Res({ passthrough: true }) res: Response,
  ) {
    return this.run(T.EXIT_BULK_UPLOAD, dto, req, res);
  }

  @Get(T.FORM_10)
  @ApiOperation({
    summary: 'PF Exits Statement - Form 10',
    description:
      'Members leaving service in the month: account number, name, father’s/husband’s name, date of and reason for leaving. A file in Keka (PDF). Required: Pay Group, Year, Month, PF Establishment ID.',
  })
  @ApiOkResponse({ type: PfStatutoryResponseDTOs[T.FORM_10] })
  form10(
    @Query() dto: PayrollRunReportRequestDTO,
    @Req() req: AuthenticatedRequest,
    @Res({ passthrough: true }) res: Response,
  ) {
    return this.run(T.FORM_10, dto, req, res);
  }

  @Get(T.FORM_5)
  @ApiOperation({
    summary: 'PF Joinee Statement - Form 5',
    description:
      'Members joining the fund in the month: account number, name, father’s/husband’s name, date of birth, sex, date of joining the fund. A file in Keka (PDF). Required: Pay Group, Year, Month, PF Establishment ID.',
  })
  @ApiOkResponse({ type: PfStatutoryResponseDTOs[T.FORM_5] })
  form5(
    @Query() dto: PayrollRunReportRequestDTO,
    @Req() req: AuthenticatedRequest,
    @Res({ passthrough: true }) res: Response,
  ) {
    return this.run(T.FORM_5, dto, req, res);
  }

  @Get(T.ECR)
  @ApiOperation({
    summary: 'PF Monthly Electronic Return (ECR)',
    description:
      'Per member: UAN, gross / EPF / EPS / EDLI wages, EE share, EPS contribution, ER share, NCP days and refunds; ECR V2 (the month) or Arrear ECR (the LOP reversal arrears). Tabs: payroll_tab CONSOLIDATED / REGULAR / OFF_CYCLE. Download as Excel, PDF or the EPFO #~# text file. Required: Pay Group, Year, Month, PF Establishment ID, ECR File Type.',
  })
  @ApiOkResponse({ type: PfStatutoryResponseDTOs[T.ECR] })
  ecr(
    @Query() dto: PayrollRunReportRequestDTO,
    @Req() req: AuthenticatedRequest,
    @Res({ passthrough: true }) res: Response,
  ) {
    return this.run(T.ECR, dto, req, res);
  }

  @Get(T.FORM_12A)
  @ApiOperation({
    summary: 'PF Monthly Statement - Form 12A (Revised)',
    description:
      'Subscriber movement (last month, new, left, net) and the month’s wages, contributions and administrative charges, for EPF, Pension Fund and EDLI. A file in Keka (PDF). Required: Pay Group, Year, Month, PF Establishment ID.',
  })
  @ApiOkResponse({ type: PfStatutoryResponseDTOs[T.FORM_12A] })
  form12A(
    @Query() dto: PayrollRunReportRequestDTO,
    @Req() req: AuthenticatedRequest,
    @Res({ passthrough: true }) res: Response,
  ) {
    return this.run(T.FORM_12A, dto, req, res);
  }

  @Get(T.JOINEE_BULK_UPLOAD)
  @ApiOperation({
    summary: 'PF new joinees bulk upload form',
    description:
      'Employees of the pay group who joined in the Date Of Joining range, with the 30 fields of the EPFO bulk member upload. Download as Excel or the #~# text file. Required: Date Of Joining (date_preset or from_date/to_date), Pay Group.',
  })
  @ApiOkResponse({ type: PfStatutoryResponseDTOs[T.JOINEE_BULK_UPLOAD] })
  joineeBulkUpload(
    @Query() dto: PayrollRunReportRequestDTO,
    @Req() req: AuthenticatedRequest,
    @Res({ passthrough: true }) res: Response,
  ) {
    return this.run(T.JOINEE_BULK_UPLOAD, dto, req, res);
  }

  @Get(T.REMITTANCE)
  @ApiOperation({
    summary: 'PF Remittance Report',
    description:
      'Per finalized run of the month: gross, EPF wages and shares, EPS wages and share, admin and EDLIS charges. `summary`: Total EPF (A/C 1), EPS (A/C 10), EDLIS (A/C 21), EPF admin charges (A/C 2, and payable with the ₹500 minimum) and non contributing employees / gross. Required: Pay Group, Year, Month, PF Establishment ID.',
  })
  @ApiOkResponse({ type: PfStatutoryResponseDTOs[T.REMITTANCE] })
  remittance(
    @Query() dto: PayrollRunReportRequestDTO,
    @Req() req: AuthenticatedRequest,
    @Res({ passthrough: true }) res: Response,
  ) {
    return this.run(T.REMITTANCE, dto, req, res);
  }

  @Get(T.SUMMARY)
  @ApiOperation({
    summary: 'PF Summary Report',
    description:
      'Per finalized run of the month with PF: UAN, PF number, ABRY, payroll type, PF date joined, pay days, employee and employer PF share. Required: Pay Group, Year, Month, PF Establishment ID.',
  })
  @ApiOkResponse({ type: PfStatutoryResponseDTOs[T.SUMMARY] })
  summary(
    @Query() dto: PayrollRunReportRequestDTO,
    @Req() req: AuthenticatedRequest,
    @Res({ passthrough: true }) res: Response,
  ) {
    return this.run(T.SUMMARY, dto, req, res);
  }

  private run(
    type: PfStatutoryReportType,
    dto: PayrollRunReportRequestDTO,
    req: AuthenticatedRequest,
    res: Response,
  ) {
    res.locals.message = FOUND;
    return this.reports.run(type, req.user!.company_id, dto);
  }
}
