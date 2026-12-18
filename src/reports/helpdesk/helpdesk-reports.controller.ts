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
import {
  HelpdeskAggregatesByAssigneeResponseDTO,
  HelpdeskAggregatesByCategoryResponseDTO,
  HelpdeskAllTicketsResponseDTO,
  HelpdeskAverageFirstResponseResponseDTO,
  HelpdeskAverageResolutionResponseDTO,
  HelpdeskClosedTicketsResponseDTO,
  HelpdeskMonthlyTrendResponseDTO,
  HelpdeskOnHoldStatsResponseDTO,
  HELPDESK_REPORT_PERMISSION,
  HelpdeskReportCatalogRequestDTO,
  HelpdeskReportCatalogResponseDTO,
  HelpdeskReportFilterOptionsResponseDTO,
  HelpdeskReportRequestDTO,
  HelpdeskReportType,
} from './dto/helpdesk-report.dto';
import { HelpdeskReportService } from './helpdesk-report.service';

const FOUND = 'Record successfully found.';

/**
 * Helpdesk report catalog, filter options and runs (paginated JSON). Columns,
 * downloads, saved views and schedules are served by the platform controller
 * under the same path (see helpdesk-reports.module.ts). Archived Tickets is
 * download-only: POST /reports/helpdesk/archived-tickets/exports.
 */
@ApiTags('reports >> helpdesk')
@ApiBearerAuth(JWT_AUTH_NAME)
@Controller('reports/helpdesk')
@UseGuards(JwtAuthGuard, PermissionGuard)
@RequirePermissions(HELPDESK_REPORT_PERMISSION)
@UsePipes(new ValidationPipe({ transform: true, whitelist: true, forbidNonWhitelisted: true }))
@ApiForbiddenResponse({ description: 'Missing the HELPDESK VIEW_REPORTS permission.' })
export class HelpdeskReportsController {
  constructor(private readonly reports: HelpdeskReportService) {}

  // --- catalog & filters ----------------------------------------------------------

  @Get()
  @ApiOperation({
    summary: 'Helpdesk reports catalog',
    description:
      'Lists the helpdesk reports with their filters, columns, and whether each runs automatically, is download-only or can be scheduled.',
  })
  @ApiOkResponse({ type: HelpdeskReportCatalogResponseDTO })
  catalog(
    @Query() dto: HelpdeskReportCatalogRequestDTO,
    @Res({ passthrough: true }) res: Response,
  ) {
    res.locals.message = FOUND;
    return this.reports.catalog(dto);
  }

  @Get('filters')
  @ApiOperation({
    summary: 'Helpdesk report filter options',
    description:
      'Dropdown options for the report filters: date range presets, ticket statuses, ticket categories, priorities and closing reasons.',
  })
  @ApiOkResponse({ type: HelpdeskReportFilterOptionsResponseDTO })
  filters(@Req() req: AuthenticatedRequest, @Res({ passthrough: true }) res: Response) {
    res.locals.message = FOUND;
    return this.reports.filterOptions(req.user!.company_id);
  }

  // --- run reports (paginated JSON) -------------------------------------------------

  @Get(HelpdeskReportType.ALL_TICKETS)
  @ApiOperation({
    summary: 'All Tickets',
    description:
      'All the tickets raised in the selected period. Filters: Date Range (Raised On), Ticket Status, Ticket Category, Priority, search.',
  })
  @ApiOkResponse({ type: HelpdeskAllTicketsResponseDTO })
  allTickets(
    @Query() dto: HelpdeskReportRequestDTO,
    @Req() req: AuthenticatedRequest,
    @Res({ passthrough: true }) res: Response,
  ) {
    return this.run(HelpdeskReportType.ALL_TICKETS, dto, req, res);
  }

  @Get(HelpdeskReportType.AVERAGE_FIRST_RESPONSE_TIME_BY_CATEGORY)
  @ApiOperation({
    summary: 'Average First Response Time by Category',
    description:
      'Average first response time per category, for tickets raised in the selected period. Filter: Date Range (Raised On).',
  })
  @ApiOkResponse({ type: HelpdeskAverageFirstResponseResponseDTO })
  averageFirstResponseTimeByCategory(
    @Query() dto: HelpdeskReportRequestDTO,
    @Req() req: AuthenticatedRequest,
    @Res({ passthrough: true }) res: Response,
  ) {
    return this.run(HelpdeskReportType.AVERAGE_FIRST_RESPONSE_TIME_BY_CATEGORY, dto, req, res);
  }

  @Get(HelpdeskReportType.AVERAGE_RESOLUTION_TIME_BY_CATEGORY)
  @ApiOperation({
    summary: 'Average Resolution Time by Category',
    description:
      'Average resolution time per category, for tickets resolved in the selected period. Filter: Date Range (Resolved On).',
  })
  @ApiOkResponse({ type: HelpdeskAverageResolutionResponseDTO })
  averageResolutionTimeByCategory(
    @Query() dto: HelpdeskReportRequestDTO,
    @Req() req: AuthenticatedRequest,
    @Res({ passthrough: true }) res: Response,
  ) {
    return this.run(HelpdeskReportType.AVERAGE_RESOLUTION_TIME_BY_CATEGORY, dto, req, res);
  }

  @Get(HelpdeskReportType.CLOSED_TICKETS)
  @ApiOperation({
    summary: 'Closed Tickets',
    description:
      'Tickets closed in the selected period. Filters: Date Range (Closed On), Ticket Category, Priority, Closing Reason, search.',
  })
  @ApiOkResponse({ type: HelpdeskClosedTicketsResponseDTO })
  closedTickets(
    @Query() dto: HelpdeskReportRequestDTO,
    @Req() req: AuthenticatedRequest,
    @Res({ passthrough: true }) res: Response,
  ) {
    return this.run(HelpdeskReportType.CLOSED_TICKETS, dto, req, res);
  }

  @Get(HelpdeskReportType.MONTHLY_TRENDS_OF_TICKETS_CREATED)
  @ApiOperation({
    summary: 'Monthly Trends of Tickets Created',
    description: 'Tickets created per month by priority. No filters (runs automatically).',
  })
  @ApiOkResponse({ type: HelpdeskMonthlyTrendResponseDTO })
  monthlyTrendsOfTicketsCreated(
    @Query() dto: HelpdeskReportRequestDTO,
    @Req() req: AuthenticatedRequest,
    @Res({ passthrough: true }) res: Response,
  ) {
    return this.run(HelpdeskReportType.MONTHLY_TRENDS_OF_TICKETS_CREATED, dto, req, res);
  }

  @Get(HelpdeskReportType.ON_HOLD_STATS_BY_CATEGORY)
  @ApiOperation({
    summary: 'Average On Hold Time of Ticket by Category',
    description:
      'Average on-hold time and tickets on hold per category, for tickets raised in the selected period. Filter: Date Range (Raised On).',
  })
  @ApiOkResponse({ type: HelpdeskOnHoldStatsResponseDTO })
  onHoldStatsByCategory(
    @Query() dto: HelpdeskReportRequestDTO,
    @Req() req: AuthenticatedRequest,
    @Res({ passthrough: true }) res: Response,
  ) {
    return this.run(HelpdeskReportType.ON_HOLD_STATS_BY_CATEGORY, dto, req, res);
  }

  @Get(HelpdeskReportType.TICKET_AGGREGATES_BY_ASSIGNEE)
  @ApiOperation({
    summary: 'Ticket Aggregates by Assignee',
    description: 'Tickets per assignee by status and priority. No filters (runs automatically).',
  })
  @ApiOkResponse({ type: HelpdeskAggregatesByAssigneeResponseDTO })
  ticketAggregatesByAssignee(
    @Query() dto: HelpdeskReportRequestDTO,
    @Req() req: AuthenticatedRequest,
    @Res({ passthrough: true }) res: Response,
  ) {
    return this.run(HelpdeskReportType.TICKET_AGGREGATES_BY_ASSIGNEE, dto, req, res);
  }

  @Get(HelpdeskReportType.TICKET_AGGREGATES_BY_CATEGORY)
  @ApiOperation({
    summary: 'Ticket Aggregates by Category',
    description: 'Tickets per category by status and priority. No filters (runs automatically).',
  })
  @ApiOkResponse({ type: HelpdeskAggregatesByCategoryResponseDTO })
  ticketAggregatesByCategory(
    @Query() dto: HelpdeskReportRequestDTO,
    @Req() req: AuthenticatedRequest,
    @Res({ passthrough: true }) res: Response,
  ) {
    return this.run(HelpdeskReportType.TICKET_AGGREGATES_BY_CATEGORY, dto, req, res);
  }

  private run(
    type: HelpdeskReportType,
    dto: HelpdeskReportRequestDTO,
    req: AuthenticatedRequest,
    res: Response,
  ) {
    res.locals.message = FOUND;
    return this.reports.run(type, req.user!.company_id, dto);
  }
}
