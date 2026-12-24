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
  GCC_STATUTORY_REPORT_PERMISSION,
  GccStatutoryReportType,
} from './dto/gcc-statutory-report.dto';
import { GccStatutoryResponseDTOs } from './dto/gcc-statutory-report.responses';
import { GccStatutoryReportService } from './gcc-statutory-report.service';

const FOUND = 'Record successfully found.';
const T = GccStatutoryReportType;

/**
 * Statutory Contribution Reports (GCC) catalog. Columns, downloads (in-progress +
 * notification), saved views and schedules are served by the platform controller
 * under the same path.
 */
@ApiTags('reports >> gcc statutory contributions')
@ApiBearerAuth(JWT_AUTH_NAME)
@Controller('reports/gcc-statutory')
@UseGuards(JwtAuthGuard, PermissionGuard)
@RequirePermissions(GCC_STATUTORY_REPORT_PERMISSION)
@UsePipes(new ValidationPipe({ transform: true, whitelist: true, forbidNonWhitelisted: true }))
@ApiForbiddenResponse({ description: 'Missing the PAYROLL PAYROLL_REPORTS permission.' })
@ApiBadRequestResponse({
  description:
    'A required filter is missing ("Please select Pay Group, Year, Month and click run to view the report").',
})
export class GccStatutoryReportsController {
  constructor(private readonly reports: GccStatutoryReportService) {}

  @Get()
  @ApiOperation({ summary: 'Statutory Contribution Reports (GCC) catalog.' })
  @ApiOkResponse({ type: PayrollRunCatalogResponseDTO })
  catalog(@Query() dto: PayrollReportCatalogRequestDTO, @Res({ passthrough: true }) res: Response) {
    res.locals.message = FOUND;
    return this.reports.catalog(dto);
  }

  @Get('filters')
  @ApiOperation({
    summary: 'Filter options',
    description: 'Pay groups, payroll months and org dimensions.',
  })
  @ApiOkResponse({ type: PayrollRunFilterOptionsResponseDTO })
  filters(@Req() req: AuthenticatedRequest, @Res({ passthrough: true }) res: Response) {
    res.locals.message = FOUND;
    return this.reports.filterOptions(req.user!.company_id);
  }

  @Get(T.DEWS_CONTRIBUTION)
  @ApiOperation({
    summary: 'DEWS Contribution Report',
    description:
      'DEWS members with a payslip in the month: DIFC upload fields (employer ID, member type, due date, name parts, IDs, address, contact, visa, dates) and the DEWS employer / employee contribution amounts and percent of Basic. Required: Pay Group, Year, Month.',
  })
  @ApiOkResponse({ type: GccStatutoryResponseDTOs[T.DEWS_CONTRIBUTION] })
  dews(
    @Query() dto: PayrollRunReportRequestDTO,
    @Req() req: AuthenticatedRequest,
    @Res({ passthrough: true }) res: Response,
  ) {
    return this.run(T.DEWS_CONTRIBUTION, dto, req, res);
  }

  @Get(T.MONTHLY_CONTRIBUTION)
  @ApiOperation({
    summary: 'Monthly Contribution Report (Monthly Social Insurance Report)',
    description:
      'Employees of pay groups with social insurance: insurance number and employee / employer shares of the month (payslip lines, else the setting rates on the insured wage). `summary` holds the share totals. Required: Pay Group, Year, Month.',
  })
  @ApiOkResponse({ type: GccStatutoryResponseDTOs[T.MONTHLY_CONTRIBUTION] })
  monthly(
    @Query() dto: PayrollRunReportRequestDTO,
    @Req() req: AuthenticatedRequest,
    @Res({ passthrough: true }) res: Response,
  ) {
    return this.run(T.MONTHLY_CONTRIBUTION, dto, req, res);
  }

  private run(
    type: GccStatutoryReportType,
    dto: PayrollRunReportRequestDTO,
    req: AuthenticatedRequest,
    res: Response,
  ) {
    res.locals.message = FOUND;
    return this.reports.run(type, req.user!.company_id, dto);
  }
}
