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
  FULL_FINAL_SETTLEMENT_REPORT_PERMISSION,
  FullFinalSettlementReportType,
} from './dto/full-final-settlement-report.dto';
import { FullFinalSettlementResponseDTOs } from './dto/full-final-settlement-report.responses';
import { FullFinalSettlementReportService } from './full-final-settlement-report.service';

const FOUND = 'Record successfully found.';
const T = FullFinalSettlementReportType;

/**
 * Full and Final Settlement catalog. Columns, downloads (in-progress +
 * notification), saved views and schedules are served by the platform controller
 * under the same path.
 */
@ApiTags('reports >> full and final settlement')
@ApiBearerAuth(JWT_AUTH_NAME)
@Controller('reports/full-final-settlement')
@UseGuards(JwtAuthGuard, PermissionGuard)
@RequirePermissions(FULL_FINAL_SETTLEMENT_REPORT_PERMISSION)
@UsePipes(new ValidationPipe({ transform: true, whitelist: true, forbidNonWhitelisted: true }))
@ApiForbiddenResponse({ description: 'Missing the PAYROLL PAYROLL_REPORTS permission.' })
@ApiBadRequestResponse({
  description:
    'A required filter is missing ("Please select Pay Group, Date Range and click run to view the report").',
})
export class FullFinalSettlementReportsController {
  constructor(private readonly reports: FullFinalSettlementReportService) {}

  @Get()
  @ApiOperation({ summary: 'Full and Final Settlement catalog.' })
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

  @Get(T.EMPLOYEE_SETTLEMENT)
  @ApiOperation({
    summary: 'Employee Full and Final Settlement Report',
    description:
      'Settlement reviews whose last working day is in the Date Range: exit details (type, reason, notice date, rehire), pay days, LOP, leave encashment days, net amount paid or recovered, and settlement status / date. `summary` holds the net totals. Required: Pay Group, Date Range.',
  })
  @ApiOkResponse({ type: FullFinalSettlementResponseDTOs[T.EMPLOYEE_SETTLEMENT] })
  settlement(
    @Query() dto: PayrollRunReportRequestDTO,
    @Req() req: AuthenticatedRequest,
    @Res({ passthrough: true }) res: Response,
  ) {
    return this.run(T.EMPLOYEE_SETTLEMENT, dto, req, res);
  }

  private run(
    type: FullFinalSettlementReportType,
    dto: PayrollRunReportRequestDTO,
    req: AuthenticatedRequest,
    res: Response,
  ) {
    res.locals.message = FOUND;
    return this.reports.run(type, req.user!.company_id, dto);
  }
}
