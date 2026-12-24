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
import { LOAN_REPORT_PERMISSION, LoanReportType } from './dto/loan-report.dto';
import { LoanResponseDTOs } from './dto/loan-report.responses';
import { LoanReportService } from './loan-report.service';

const FOUND = 'Record successfully found.';
const T = LoanReportType;

/**
 * Loan Reports catalog. Columns, downloads (in-progress +
 * notification), saved views and schedules are served by the platform controller
 * under the same path.
 */
@ApiTags('reports >> loans')
@ApiBearerAuth(JWT_AUTH_NAME)
@Controller('reports/loans')
@UseGuards(JwtAuthGuard, PermissionGuard)
@RequirePermissions(LOAN_REPORT_PERMISSION)
@UsePipes(new ValidationPipe({ transform: true, whitelist: true, forbidNonWhitelisted: true }))
@ApiForbiddenResponse({ description: 'Missing the PAYROLL PAYROLL_REPORTS permission.' })
@ApiBadRequestResponse({
  description:
    'A required filter is missing (Date Range for Loan Request / Status; Pay Group, Year, Month for Monthly Loan EMI).',
})
export class LoanReportsController {
  constructor(private readonly reports: LoanReportService) {}

  @Get()
  @ApiOperation({ summary: 'Loan Reports catalog.' })
  @ApiOkResponse({ type: PayrollRunCatalogResponseDTO })
  catalog(@Query() dto: PayrollReportCatalogRequestDTO, @Res({ passthrough: true }) res: Response) {
    res.locals.message = FOUND;
    return this.reports.catalog(dto);
  }

  @Get('filters')
  @ApiOperation({
    summary: 'Filter options',
    description: 'Pay groups, payroll months, org dimensions, loan categories and date presets.',
  })
  @ApiOkResponse({ type: PayrollRunFilterOptionsResponseDTO })
  filters(@Req() req: AuthenticatedRequest, @Res({ passthrough: true }) res: Response) {
    res.locals.message = FOUND;
    return this.reports.filterOptions(req.user!.company_id);
  }

  @Get(T.REQUESTS)
  @ApiOperation({
    summary: 'Loan Request Report',
    description:
      'Salary advances (HRMS loan ledger withdrawals) released in the Date Range: amount, category, requested on / by and status. Required: Date Range.',
  })
  @ApiOkResponse({ type: LoanResponseDTOs[T.REQUESTS] })
  requests(
    @Query() dto: PayrollRunReportRequestDTO,
    @Req() req: AuthenticatedRequest,
    @Res({ passthrough: true }) res: Response,
  ) {
    return this.run(T.REQUESTS, dto, req, res);
  }

  @Get(T.STATUS)
  @ApiOperation({
    summary: 'Loan Status Report',
    description:
      'Loans released in the Date Range with status (Active / Closed) and outstanding principal after repayments (applied oldest loan first). `summary` holds loan and outstanding totals. Required: Date Range.',
  })
  @ApiOkResponse({ type: LoanResponseDTOs[T.STATUS] })
  status(
    @Query() dto: PayrollRunReportRequestDTO,
    @Req() req: AuthenticatedRequest,
    @Res({ passthrough: true }) res: Response,
  ) {
    return this.run(T.STATUS, dto, req, res);
  }

  @Get(T.MONTHLY_EMI)
  @ApiOperation({
    summary: 'Monthly Loan EMI Report',
    description:
      "Loan recoveries (EMIs) deducted in the finalized payslips of the month, with the employee's loan amount and release date. Required: Pay Group, Year, Month.",
  })
  @ApiOkResponse({ type: LoanResponseDTOs[T.MONTHLY_EMI] })
  monthlyEmi(
    @Query() dto: PayrollRunReportRequestDTO,
    @Req() req: AuthenticatedRequest,
    @Res({ passthrough: true }) res: Response,
  ) {
    return this.run(T.MONTHLY_EMI, dto, req, res);
  }

  @Get(T.OUTSTANDING)
  @ApiOperation({
    summary: 'Outstanding Loan Report',
    description:
      'Loans with a balance left: repaid and outstanding amounts. The Category column is hidden by default. No required filters.',
  })
  @ApiOkResponse({ type: LoanResponseDTOs[T.OUTSTANDING] })
  outstanding(
    @Query() dto: PayrollRunReportRequestDTO,
    @Req() req: AuthenticatedRequest,
    @Res({ passthrough: true }) res: Response,
  ) {
    return this.run(T.OUTSTANDING, dto, req, res);
  }

  private run(
    type: LoanReportType,
    dto: PayrollRunReportRequestDTO,
    req: AuthenticatedRequest,
    res: Response,
  ) {
    res.locals.message = FOUND;
    return this.reports.run(type, req.user!.company_id, dto);
  }
}
