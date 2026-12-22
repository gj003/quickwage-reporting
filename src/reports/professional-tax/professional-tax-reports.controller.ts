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
  PayrollRunReportFiltersDTO,
  PayrollRunReportRequestDTO,
} from '../payroll-run/dto/payroll-run-report.dto';
import {
  LwfReportType,
  PROFESSIONAL_TAX_REPORT_PERMISSION,
  ProfessionalTaxReportType,
} from './dto/professional-tax-report.dto';
import { ProfessionalTaxResponseDTOs } from './dto/professional-tax-report.responses';
import { LwfReportService, ProfessionalTaxReportService } from './professional-tax-report.service';

const FOUND = 'Record successfully found.';
const MISSING_REQUIRED =
  'A required filter is missing ("Please select Pay Group, Year, Month and click run to view the report").';
const T = ProfessionalTaxReportType;

const L = LwfReportType;

/**
 * Professional Tax Reports catalog. Columns, downloads (in-progress + notification), saved views
 * and schedules are served by the platform controller under the same path.
 */
@ApiTags('reports >> professional tax')
@ApiBearerAuth(JWT_AUTH_NAME)
@Controller('reports/professional-tax')
@UseGuards(JwtAuthGuard, PermissionGuard)
@RequirePermissions(PROFESSIONAL_TAX_REPORT_PERMISSION)
@UsePipes(new ValidationPipe({ transform: true, whitelist: true, forbidNonWhitelisted: true }))
@ApiForbiddenResponse({ description: 'Missing the PAYROLL PAYROLL_REPORTS permission.' })
@ApiBadRequestResponse({ description: MISSING_REQUIRED })
export class ProfessionalTaxReportsController {
  constructor(private readonly reports: ProfessionalTaxReportService) {}

  @Get()
  @ApiOperation({ summary: 'Professional Tax Reports catalog.' })
  @ApiOkResponse({ type: PayrollRunCatalogResponseDTO })
  catalog(@Query() dto: PayrollReportCatalogRequestDTO, @Res({ passthrough: true }) res: Response) {
    res.locals.message = FOUND;
    return this.reports.catalog(dto);
  }

  @Get('filters')
  @ApiOperation({
    summary: 'Filter options',
    description:
      'Pay groups, payroll months, financial years, PT states (`ptStates`), PT establishments (`ptEstablishments`) and org dimensions.',
  })
  @ApiOkResponse({ type: PayrollRunFilterOptionsResponseDTO })
  filters(@Req() req: AuthenticatedRequest, @Res({ passthrough: true }) res: Response) {
    res.locals.message = FOUND;
    return this.reports.filterOptions(req.user!.company_id);
  }

  @Get(T.MONTHLY_STATEMENT)
  @ApiOperation({
    summary: 'PT Monthly Statement',
    description:
      'Per finalized run with PT in the month: PT gross, tax amount, state and establishment. Filter by State (`states`) and Establishment ID. Required: Pay Group, Year, Month.',
  })
  @ApiOkResponse({ type: ProfessionalTaxResponseDTOs[T.MONTHLY_STATEMENT] })
  monthlyStatement(
    @Query() dto: PayrollRunReportRequestDTO,
    @Req() req: AuthenticatedRequest,
    @Res({ passthrough: true }) res: Response,
  ) {
    return this.run(T.MONTHLY_STATEMENT, dto, req, res);
  }

  @Get(T.OVERRIDES)
  @ApiOperation({
    summary: 'PT Override Report',
    description:
      'PT overrides of the financial year: gross salary, monthly regular PT, PT override, override range and comment. Required: Pay Group, Financial Year.',
  })
  @ApiOkResponse({ type: ProfessionalTaxResponseDTOs[T.OVERRIDES] })
  overrides(
    @Query() dto: PayrollRunReportRequestDTO,
    @Req() req: AuthenticatedRequest,
    @Res({ passthrough: true }) res: Response,
  ) {
    return this.run(T.OVERRIDES, dto, req, res);
  }

  @Get(T.STATE_WISE)
  @ApiOperation({
    summary: 'PT State Wise Report (Form 5)',
    description:
      'Per PT state and establishment: total employees, gross and tax. `summary` holds the totals row. `actions` is the PT Monthly Statement query of that state (its Form 5). Required: Pay Group, Year, Month.',
  })
  @ApiOkResponse({ type: ProfessionalTaxResponseDTOs[T.STATE_WISE] })
  stateWise(
    @Query() dto: PayrollRunReportRequestDTO,
    @Req() req: AuthenticatedRequest,
    @Res({ passthrough: true }) res: Response,
  ) {
    return this.run(T.STATE_WISE, dto, req, res);
  }

  private run(
    type: ProfessionalTaxReportType,
    dto: PayrollRunReportRequestDTO,
    req: AuthenticatedRequest,
    res: Response,
  ) {
    res.locals.message = FOUND;
    return this.reports.run(type, req.user!.company_id, dto);
  }
}

/**
 * LWF Statutory Forms catalog. Columns, downloads (in-progress + notification), saved views
 * and schedules are served by the platform controller under the same path.
 */
@ApiTags('reports >> lwf statutory forms')
@ApiBearerAuth(JWT_AUTH_NAME)
@Controller('reports/lwf-statutory')
@UseGuards(JwtAuthGuard, PermissionGuard)
@RequirePermissions(PROFESSIONAL_TAX_REPORT_PERMISSION)
@UsePipes(new ValidationPipe({ transform: true, whitelist: true, forbidNonWhitelisted: true }))
@ApiForbiddenResponse({ description: 'Missing the PAYROLL PAYROLL_REPORTS permission.' })
@ApiBadRequestResponse({ description: MISSING_REQUIRED })
export class LwfReportsController {
  constructor(private readonly reports: LwfReportService) {}

  @Get()
  @ApiOperation({ summary: 'LWF Statutory Forms catalog.' })
  @ApiOkResponse({ type: PayrollRunCatalogResponseDTO })
  catalog(@Query() dto: PayrollReportCatalogRequestDTO, @Res({ passthrough: true }) res: Response) {
    res.locals.message = FOUND;
    return this.reports.catalog(dto);
  }

  @Get('filters')
  @ApiOperation({
    summary: 'Filter options',
    description: 'Pay groups, payroll months, LWF states (`lwfStates`) and org dimensions.',
  })
  @ApiOkResponse({ type: PayrollRunFilterOptionsResponseDTO })
  filters(@Req() req: AuthenticatedRequest, @Res({ passthrough: true }) res: Response) {
    res.locals.message = FOUND;
    return this.reports.filterOptions(req.user!.company_id);
  }

  @Get(L.CONTRIBUTION_FORM)
  @ApiOperation({
    summary: 'LWF Contribution Form',
    description:
      'Employees with LWF deducted in the state in the month (or each month of the year when month is omitted): gross wages, employee, employer and total contribution. Required: Pay Group, Year, State.',
  })
  @ApiOkResponse({ type: ProfessionalTaxResponseDTOs[L.CONTRIBUTION_FORM] })
  contributionForm(
    @Query() dto: PayrollRunReportRequestDTO,
    @Req() req: AuthenticatedRequest,
    @Res({ passthrough: true }) res: Response,
  ) {
    return this.run(L.CONTRIBUTION_FORM, dto, req, res);
  }

  @Get(`${L.CONTRIBUTION_FORM}/forms`)
  @ApiOperation({
    summary: 'LWF contribution forms of a state (the form list)',
    description:
      'Keka\'s list "LWF contribution form for the month of June / December": the months of the year with LWF deducted in the state, each with the filters to run or download (POST lwf-contribution-form/exports) that month\'s form. Required: Pay Group, Year, State.',
  })
  @ApiOkResponse({ description: 'state, title and list of { year, month, label, filters }.' })
  forms(
    @Query() dto: PayrollRunReportFiltersDTO,
    @Req() req: AuthenticatedRequest,
    @Res({ passthrough: true }) res: Response,
  ) {
    res.locals.message = FOUND;
    return this.reports.forms(req.user!.company_id, dto);
  }

  private run(
    type: LwfReportType,
    dto: PayrollRunReportRequestDTO,
    req: AuthenticatedRequest,
    res: Response,
  ) {
    res.locals.message = FOUND;
    return this.reports.run(type, req.user!.company_id, dto);
  }
}
