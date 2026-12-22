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
  PAYROLL_YTD_REPORT_PERMISSION,
  PayrollYtdReportType,
  PayrollYtdResponseDTOs,
} from './dto/payroll-ytd-report.dto';
import { PayrollYtdReportService } from './payroll-ytd-report.service';

const FOUND = 'Record successfully found.';
const MISSING_REQUIRED =
  'A required filter is missing ("Please select Pay Group, From Year, From Month, To Year, To Month and click run to view the report"), or To is before From.';
const RANGE = 'Required: Pay Group, From Year, From Month, To Year, To Month (at most 24 months).';
const T = PayrollYtdReportType;

/**
 * YTD report catalog, filter options and runs (paginated JSON). Columns,
 * downloads (in-progress + notification), saved views and schedules are
 * served by the platform controller under the same path.
 */
@ApiTags('reports >> payroll ytd')
@ApiBearerAuth(JWT_AUTH_NAME)
@Controller('reports/payroll-ytd')
@UseGuards(JwtAuthGuard, PermissionGuard)
@RequirePermissions(PAYROLL_YTD_REPORT_PERMISSION)
@UsePipes(new ValidationPipe({ transform: true, whitelist: true, forbidNonWhitelisted: true }))
@ApiForbiddenResponse({ description: 'Missing the PAYROLL PAYROLL_REPORTS permission.' })
@ApiBadRequestResponse({ description: MISSING_REQUIRED })
export class PayrollYtdReportsController {
  constructor(private readonly reports: PayrollYtdReportService) {}

  @Get()
  @ApiOperation({
    summary: 'YTD reports catalog',
    description: 'The YTD reports with their filters, required filters, columns and formats.',
  })
  @ApiOkResponse({ type: PayrollRunCatalogResponseDTO })
  catalog(@Query() dto: PayrollReportCatalogRequestDTO, @Res({ passthrough: true }) res: Response) {
    res.locals.message = FOUND;
    return this.reports.catalog(dto);
  }

  @Get('filters')
  @ApiOperation({
    summary: 'YTD report filter options',
    description:
      'Dropdown options: countries, pay groups, finalized payroll months per pay group (From / To Year and Month), employment statuses, job titles, cost centers, business units, departments and locations.',
  })
  @ApiOkResponse({ type: PayrollRunFilterOptionsResponseDTO })
  filters(@Req() req: AuthenticatedRequest, @Res({ passthrough: true }) res: Response) {
    res.locals.message = FOUND;
    return this.reports.filterOptions(req.user!.company_id);
  }

  @Get(T.GROSS)
  @ApiOperation({
    summary: 'All Employee Gross YTD Report',
    description: `Gross pay per employee: GROSS TOTAL and one column per month ("jan 2026"). ${RANGE}`,
  })
  @ApiOkResponse({ type: PayrollYtdResponseDTOs[T.GROSS] })
  gross(
    @Query() dto: PayrollRunReportRequestDTO,
    @Req() req: AuthenticatedRequest,
    @Res({ passthrough: true }) res: Response,
  ) {
    return this.run(T.GROSS, dto, req, res);
  }

  @Get(T.PF)
  @ApiOperation({
    summary: 'All Employee PF YTD Report',
    description: `PF employee and employer share per employee: totals and per month ("jan 2026 PF Employee"). ${RANGE}`,
  })
  @ApiOkResponse({ type: PayrollYtdResponseDTOs[T.PF] })
  pf(
    @Query() dto: PayrollRunReportRequestDTO,
    @Req() req: AuthenticatedRequest,
    @Res({ passthrough: true }) res: Response,
  ) {
    return this.run(T.PF, dto, req, res);
  }

  @Get(T.SALARY)
  @ApiOperation({
    summary: 'All Employee Salary YTD Report',
    description: `Per employee, each earning component, PF and income tax summed over the range; Details lists the months. Pay Group may list several pay groups; Country optional. ${RANGE}`,
  })
  @ApiOkResponse({ type: PayrollYtdResponseDTOs[T.SALARY] })
  salary(
    @Query() dto: PayrollRunReportRequestDTO,
    @Req() req: AuthenticatedRequest,
    @Res({ passthrough: true }) res: Response,
  ) {
    return this.run(T.SALARY, dto, req, res);
  }

  @Get(T.TDS)
  @ApiOperation({
    summary: 'All Employee TDS YTD Report',
    description: `Income tax (TDS) withheld per employee: TOTAL TDS and per month. ${RANGE}`,
  })
  @ApiOkResponse({ type: PayrollYtdResponseDTOs[T.TDS] })
  tds(
    @Query() dto: PayrollRunReportRequestDTO,
    @Req() req: AuthenticatedRequest,
    @Res({ passthrough: true }) res: Response,
  ) {
    return this.run(T.TDS, dto, req, res);
  }

  @Get(T.MONTH_ON_MONTH)
  @ApiOperation({
    summary: 'All Employees Month-on-Month YTD Report',
    description: `One row per employee and payroll month: bank and statutory details, payable units, components and gross to net. ${RANGE}`,
  })
  @ApiOkResponse({ type: PayrollYtdResponseDTOs[T.MONTH_ON_MONTH] })
  monthOnMonth(
    @Query() dto: PayrollRunReportRequestDTO,
    @Req() req: AuthenticatedRequest,
    @Res({ passthrough: true }) res: Response,
  ) {
    return this.run(T.MONTH_ON_MONTH, dto, req, res);
  }

  private run(
    type: PayrollYtdReportType,
    dto: PayrollRunReportRequestDTO,
    req: AuthenticatedRequest,
    res: Response,
  ) {
    res.locals.message = FOUND;
    return this.reports.run(type, req.user!.company_id, dto);
  }
}
