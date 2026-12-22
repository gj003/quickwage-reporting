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
  ESI_STATUTORY_REPORT_PERMISSION,
  EsiStatutoryReportType,
} from './dto/esi-statutory-report.dto';
import { EsiStatutoryResponseDTOs } from './dto/esi-statutory-report.responses';
import { EsiStatutoryReportService } from './esi-statutory-report.service';

const FOUND = 'Record successfully found.';
const MISSING_REQUIRED =
  'A required filter is missing ("Please select Pay Group, Year, Month, Establishment ID and click run to view the report").';
const T = EsiStatutoryReportType;

/**
 * ESI statutory form catalog, filter options and runs (paginated JSON).
 * Columns, downloads (in-progress + notification), saved views and schedules
 * are served by the platform controller under the same path.
 */
@ApiTags('reports >> esi statutory forms')
@ApiBearerAuth(JWT_AUTH_NAME)
@Controller('reports/esi-statutory')
@UseGuards(JwtAuthGuard, PermissionGuard)
@RequirePermissions(ESI_STATUTORY_REPORT_PERMISSION)
@UsePipes(new ValidationPipe({ transform: true, whitelist: true, forbidNonWhitelisted: true }))
@ApiForbiddenResponse({ description: 'Missing the PAYROLL PAYROLL_REPORTS permission.' })
@ApiBadRequestResponse({ description: MISSING_REQUIRED })
export class EsiStatutoryReportsController {
  constructor(private readonly reports: EsiStatutoryReportService) {}

  @Get()
  @ApiOperation({
    summary: 'ESI statutory forms catalog',
    description:
      'The ESI statutory forms with their filters, required filters, columns, formats, output (view: a grid; download: a form file in Keka) and whether they can be scheduled.',
  })
  @ApiOkResponse({ type: PayrollRunCatalogResponseDTO })
  catalog(@Query() dto: PayrollReportCatalogRequestDTO, @Res({ passthrough: true }) res: Response) {
    res.locals.message = FOUND;
    return this.reports.catalog(dto);
  }

  @Get('filters')
  @ApiOperation({
    summary: 'ESI statutory form filter options',
    description:
      'Dropdown options: pay groups, finalized payroll months, financial years, ESI establishments (`esiEstablishments`, with their pay groups), Monthly Return tabs (`payrollTabs`) and the org dimensions.',
  })
  @ApiOkResponse({ type: PayrollRunFilterOptionsResponseDTO })
  filters(@Req() req: AuthenticatedRequest, @Res({ passthrough: true }) res: Response) {
    res.locals.message = FOUND;
    return this.reports.filterOptions(req.user!.company_id);
  }

  @Get(T.CONTRIBUTION_REGISTER)
  @ApiOperation({
    summary: 'Contribution Register (Form 5)',
    description:
      'Form V: per insured person with ESI in the month: insurance number, name, days paid, total wages, employee contribution, average daily wages, within the ₹21,000 ceiling, remarks. A file in Keka (PDF). Required: Pay Group, Year, Month, Establishment ID.',
  })
  @ApiOkResponse({ type: EsiStatutoryResponseDTOs[T.CONTRIBUTION_REGISTER] })
  contributionRegister(
    @Query() dto: PayrollRunReportRequestDTO,
    @Req() req: AuthenticatedRequest,
    @Res({ passthrough: true }) res: Response,
  ) {
    return this.run(T.CONTRIBUTION_REGISTER, dto, req, res);
  }

  @Get(T.MONTHLY_RETURN)
  @ApiOperation({
    summary: 'ESI Monthly Return (Electronic)',
    description:
      'Per insured person of the month: IP number and name, pay days, total monthly wages, reason for zero working days and last working day. Tabs: payroll_tab CONSOLIDATED / REGULAR / OFF_CYCLE. Required: Pay Group, Year, Month, Establishment ID.',
  })
  @ApiOkResponse({ type: EsiStatutoryResponseDTOs[T.MONTHLY_RETURN] })
  monthlyReturn(
    @Query() dto: PayrollRunReportRequestDTO,
    @Req() req: AuthenticatedRequest,
    @Res({ passthrough: true }) res: Response,
  ) {
    return this.run(T.MONTHLY_RETURN, dto, req, res);
  }

  @Get(T.MONTHLY_STATEMENT)
  @ApiOperation({
    summary: 'ESI Monthly Statement',
    description:
      'Per finalized run with ESI: insurance number, location, payroll type, employee and employer share, ESI gross. `summary`: total employee share, employer share and ESI gross. Required: Pay Group, Year, Month, Establishment ID.',
  })
  @ApiOkResponse({ type: EsiStatutoryResponseDTOs[T.MONTHLY_STATEMENT] })
  monthlyStatement(
    @Query() dto: PayrollRunReportRequestDTO,
    @Req() req: AuthenticatedRequest,
    @Res({ passthrough: true }) res: Response,
  ) {
    return this.run(T.MONTHLY_STATEMENT, dto, req, res);
  }

  @Get(T.OVERRIDES)
  @ApiOperation({
    summary: 'ESI Overrides',
    description:
      'ESI overrides of the financial year: monthly gross, regular and overridden employee / employer ESI, override month and comment. Required: Pay Group, Financial Year, Establishment ID.',
  })
  @ApiOkResponse({ type: EsiStatutoryResponseDTOs[T.OVERRIDES] })
  overrides(
    @Query() dto: PayrollRunReportRequestDTO,
    @Req() req: AuthenticatedRequest,
    @Res({ passthrough: true }) res: Response,
  ) {
    return this.run(T.OVERRIDES, dto, req, res);
  }

  @Get(T.SUMMARY)
  @ApiOperation({
    summary: 'ESI Summary Report',
    description:
      'Per finalized run with ESI: ESI number, payroll type, pay days, employee and employer ESI share. Required: Pay Group, Year, Month, Establishment ID.',
  })
  @ApiOkResponse({ type: EsiStatutoryResponseDTOs[T.SUMMARY] })
  summary(
    @Query() dto: PayrollRunReportRequestDTO,
    @Req() req: AuthenticatedRequest,
    @Res({ passthrough: true }) res: Response,
  ) {
    return this.run(T.SUMMARY, dto, req, res);
  }

  private run(
    type: EsiStatutoryReportType,
    dto: PayrollRunReportRequestDTO,
    req: AuthenticatedRequest,
    res: Response,
  ) {
    res.locals.message = FOUND;
    return this.reports.run(type, req.user!.company_id, dto);
  }
}
