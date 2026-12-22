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
  ApiNotFoundResponse,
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
  COMPONENT_CLAIM_REPORT_PERMISSION,
  ComponentClaimCatalogResponseDTO,
  ComponentClaimFilterOptionsResponseDTO,
  ComponentClaimReportRequestDTO,
  ComponentClaimReportType,
  ComponentClaimResponseDTOs,
} from './dto/component-claim-report.dto';
import { ComponentClaimReportService } from './component-claim-report.service';

const FOUND = 'Record successfully found.';
const MISSING_REQUIRED =
  'A required filter is missing ("Please select Pay Group, Financial Year and click run to view the report").';
const NOT_FOUND = 'The component is not a reimbursable component of the company.';
const T = ComponentClaimReportType;

/**
 * Component claim report catalog, filter options and runs (paginated JSON).
 * Columns, downloads (in-progress + notification), saved views and schedules
 * are served by the platform controller under the same path (see
 * component-claim-reports.module.ts).
 */
@ApiTags('reports >> component claims')
@ApiBearerAuth(JWT_AUTH_NAME)
@Controller('reports/component-claims')
@UseGuards(JwtAuthGuard, PermissionGuard)
@RequirePermissions(COMPONENT_CLAIM_REPORT_PERMISSION)
@UsePipes(new ValidationPipe({ transform: true, whitelist: true, forbidNonWhitelisted: true }))
@ApiForbiddenResponse({ description: 'Missing the PAYROLL PAYROLL_REPORTS permission.' })
export class ComponentClaimReportsController {
  constructor(private readonly reports: ComponentClaimReportService) {}

  @Get()
  @ApiOperation({
    summary: 'Component claim reports catalog',
    description:
      'The cards of Payroll > Reports > Component Claim Reports: for every reimbursable component of the company, "Annual <component> Claim Report" (type annual-component-claim) and "<component>" (type component-claim). Open a card by running its type with its component_id.',
  })
  @ApiOkResponse({ type: ComponentClaimCatalogResponseDTO })
  catalog(
    @Query() dto: PayrollReportCatalogRequestDTO,
    @Req() req: AuthenticatedRequest,
    @Res({ passthrough: true }) res: Response,
  ) {
    res.locals.message = FOUND;
    return this.reports.catalog(req.user!.company_id, dto);
  }

  @Get('filters')
  @ApiOperation({
    summary: 'Component claim report filter options',
    description:
      'Dropdown options: reimbursable components, pay groups, finalized payroll months per pay group (Year / Month), financial years, employment statuses, job titles, cost centers, business units, departments and locations.',
  })
  @ApiOkResponse({ type: ComponentClaimFilterOptionsResponseDTO })
  filters(@Req() req: AuthenticatedRequest, @Res({ passthrough: true }) res: Response) {
    res.locals.message = FOUND;
    return this.reports.filterOptions(req.user!.company_id);
  }

  @Get(T.ANNUAL)
  @ApiOperation({
    summary: 'Annual <component> Claim Report',
    description:
      'Per employee, the component over a financial year: Total Accrued (finalized payroll), Claimed, Paid, Paid as Taxable, Voided and Remaining Balance. Required: component_id, Pay Group, Financial Year.',
  })
  @ApiOkResponse({ type: ComponentClaimResponseDTOs[T.ANNUAL] })
  @ApiBadRequestResponse({ description: MISSING_REQUIRED })
  @ApiNotFoundResponse({ description: NOT_FOUND })
  annual(
    @Query() dto: ComponentClaimReportRequestDTO,
    @Req() req: AuthenticatedRequest,
    @Res({ passthrough: true }) res: Response,
  ) {
    res.locals.message = FOUND;
    return this.reports.run(T.ANNUAL, req.user!.company_id, dto);
  }

  @Get(T.MONTHLY)
  @ApiOperation({
    summary: '<component> (monthly claim report)',
    description:
      'Per employee, the component in a month: regular and arrear accumulated amount, paid, total unclaimed balance, unclaimed amount action and pending claims. Required: component_id, Pay Group, Year, Month.',
  })
  @ApiOkResponse({ type: ComponentClaimResponseDTOs[T.MONTHLY] })
  @ApiBadRequestResponse({ description: MISSING_REQUIRED })
  @ApiNotFoundResponse({ description: NOT_FOUND })
  monthly(
    @Query() dto: ComponentClaimReportRequestDTO,
    @Req() req: AuthenticatedRequest,
    @Res({ passthrough: true }) res: Response,
  ) {
    res.locals.message = FOUND;
    return this.reports.run(T.MONTHLY, req.user!.company_id, dto);
  }
}
