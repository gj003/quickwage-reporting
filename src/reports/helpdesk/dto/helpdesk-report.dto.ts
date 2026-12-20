import { faker } from '@faker-js/faker';
import { ApiProperty, ApiPropertyOptional, IntersectionType } from '@nestjs/swagger';
import {
  IsEnum,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  Validate,
  ValidateIf,
} from 'class-validator';
import { MODULE_NAME, RolePermissionType } from 'src/common/enum';
import type { RequiredPermission } from 'src/auth/auth.decorators';
import {
  PaginatedResponseDTO,
  PaginationRequestDTO,
  SuccessResponseDTO,
  ToDateNotBeforeFromDateConstraint,
} from 'src/common/classes/pagination.dto';

/** Module code stored on helpdesk exports, views and schedules. */
export const REPORT_MODULE_HELPDESK = 'HELPDESK';

/** Permission for every helpdesk report API (HRMS Helpdesk > View Reports). */
export const HELPDESK_REPORT_PERMISSION: RequiredPermission = {
  module: MODULE_NAME.HELPDESK,
  action: RolePermissionType.VIEW_REPORTS,
};

// ---------------------------------------------------------------------------
// Enum-like values
// ---------------------------------------------------------------------------

export enum HelpdeskReportType {
  ALL_TICKETS = 'all-tickets',
  ARCHIVED_TICKETS = 'archived-tickets',
  AVERAGE_FIRST_RESPONSE_TIME_BY_CATEGORY = 'average-first-response-time-by-category',
  AVERAGE_RESOLUTION_TIME_BY_CATEGORY = 'average-resolution-time-by-category',
  CLOSED_TICKETS = 'closed-tickets',
  MONTHLY_TRENDS_OF_TICKETS_CREATED = 'monthly-trends-of-tickets-created',
  ON_HOLD_STATS_BY_CATEGORY = 'on-hold-stats-by-category',
  TICKET_AGGREGATES_BY_ASSIGNEE = 'ticket-aggregates-by-assignee',
  TICKET_AGGREGATES_BY_CATEGORY = 'ticket-aggregates-by-category',
}

/** "Ticket Status" filter (Keka's four buckets over the HRMS ticket statuses). */
export enum HelpdeskTicketStatus {
  OPEN = 'OPEN',
  IN_PROGRESS = 'IN_PROGRESS',
  ON_HOLD = 'ON_HOLD',
  CLOSED = 'CLOSED',
}

/** "Priority" filter; NA is a ticket without priority (HRMS `normal`). */
export enum HelpdeskTicketPriority {
  NA = 'NA',
  LOW = 'LOW',
  MEDIUM = 'MEDIUM',
  HIGH = 'HIGH',
}

/**
 * "Date Range" presets. A preset is resolved when the report runs, so a saved
 * view or schedule with LAST_7_DAYS always covers the latest seven days.
 */
export enum HelpdeskDatePreset {
  LAST_7_DAYS = 'LAST_7_DAYS',
  LAST_14_DAYS = 'LAST_14_DAYS',
  LAST_30_DAYS = 'LAST_30_DAYS',
  LAST_3_MONTHS = 'LAST_3_MONTHS',
  LAST_6_MONTHS = 'LAST_6_MONTHS',
  LAST_1_YEAR = 'LAST_1_YEAR',
  CUSTOM = 'CUSTOM',
}

/** Filter names a report can accept (see the catalog's `filters`). */
export type HelpdeskReportFilterKey =
  | 'date_range'
  | 'date_preset'
  | 'status'
  | 'category_ids'
  | 'priority'
  | 'closing_reason_ids'
  | 'search';

const csvOf = (values: string[]) => new RegExp(`^(${values.join('|')})(,(${values.join('|')}))*$`);
const UUID = '[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}';
const CSV_UUIDS = new RegExp(`^${UUID}(,${UUID})*$`);
const ISO_DATE = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;

// ---------------------------------------------------------------------------
// Requests
// ---------------------------------------------------------------------------

/**
 * Filters shared by the helpdesk reports. Each report accepts only the
 * filters listed in its catalog entry (GET /reports/helpdesk); others are
 * rejected. Multi-select filters are comma-separated.
 */
export class HelpdeskReportFiltersDTO {
  @ApiPropertyOptional({
    enum: HelpdeskDatePreset,
    description:
      'Date Range preset, resolved in the report time zone when the report runs (so saved views and schedules roll forward). Use CUSTOM (or omit) with from_date/to_date.',
    example: HelpdeskDatePreset.LAST_30_DAYS,
  })
  @IsOptional()
  @IsEnum(HelpdeskDatePreset)
  date_preset?: HelpdeskDatePreset;

  @ApiPropertyOptional({
    description:
      'Inclusive start date (YYYY-MM-DD) of a custom range. The date filtered depends on the report: Raised On, Closed On, ...',
    example: '2026-12-01',
  })
  @IsOptional()
  @Matches(ISO_DATE, { message: 'from_date must be a valid date in YYYY-MM-DD format' })
  from_date?: string;

  @ApiPropertyOptional({
    description: 'Inclusive end date (YYYY-MM-DD) of a custom range; not before from_date.',
    example: '2026-12-31',
  })
  @IsOptional()
  @Matches(ISO_DATE, { message: 'to_date must be a valid date in YYYY-MM-DD format' })
  @ValidateIf((o: HelpdeskReportFiltersDTO) => !!o.from_date && !!o.to_date)
  @Validate(ToDateNotBeforeFromDateConstraint)
  to_date?: string;

  @ApiPropertyOptional({
    description: `Comma-separated ticket statuses: ${Object.values(HelpdeskTicketStatus).join(', ')}.`,
    example: `${HelpdeskTicketStatus.OPEN},${HelpdeskTicketStatus.ON_HOLD}`,
  })
  @IsOptional()
  @Matches(csvOf(Object.values(HelpdeskTicketStatus)), {
    message: `status must be a comma-separated list of: ${Object.values(HelpdeskTicketStatus).join(', ')}`,
  })
  status?: string;

  @ApiPropertyOptional({
    description: 'Comma-separated ticket category ids (UUID) from GET /reports/helpdesk/filters.',
    example: faker.string.uuid(),
  })
  @IsOptional()
  @Matches(CSV_UUIDS, { message: 'category_ids must be a comma-separated list of UUIDs' })
  category_ids?: string;

  @ApiPropertyOptional({
    description: `Comma-separated priorities: ${Object.values(HelpdeskTicketPriority).join(', ')} (NA = no priority).`,
    example: `${HelpdeskTicketPriority.HIGH},${HelpdeskTicketPriority.MEDIUM}`,
  })
  @IsOptional()
  @Matches(csvOf(Object.values(HelpdeskTicketPriority)), {
    message: `priority must be a comma-separated list of: ${Object.values(HelpdeskTicketPriority).join(', ')}`,
  })
  priority?: string;

  @ApiPropertyOptional({
    description: 'Comma-separated closing reason ids (UUID) from GET /reports/helpdesk/filters.',
    example: faker.string.uuid(),
  })
  @IsOptional()
  @Matches(CSV_UUIDS, { message: 'closing_reason_ids must be a comma-separated list of UUIDs' })
  closing_reason_ids?: string;

  @ApiPropertyOptional({
    description:
      'Case-insensitive partial match on ticket number, title, raiser (number/name), assignee name and category.',
    example: 'HD',
  })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  search?: string;
}

/** Run a report: filters plus pagination (page, limit max 500) and column choice. */
export class HelpdeskReportRequestDTO extends IntersectionType(
  PaginationRequestDTO,
  HelpdeskReportFiltersDTO,
) {
  @ApiPropertyOptional({
    description:
      'Comma-separated column keys to return, in display order (see GET /reports/helpdesk/{type}/columns). Default: all.',
    example: 'ticket_number,title,ticket_raised_by,priority,ticket_status',
  })
  @IsOptional()
  @Matches(/^[a-z0-9_]+(,[a-z0-9_]+)*$/, {
    message: 'columns must be a comma-separated list of column keys',
  })
  columns?: string;
}

// ---------------------------------------------------------------------------
// Row DTOs (keys match the report definitions' column keys)
// ---------------------------------------------------------------------------

const isoDate = () => faker.date.recent({ days: 30 }).toISOString().slice(0, 10);
const personName = () => faker.person.fullName();
const ticketNumber = () => `HD${faker.string.numeric(6)}`;

class HelpdeskTicketBaseRowDTO {
  @ApiProperty({ example: ticketNumber() }) ticket_number: string;
  @ApiProperty({ example: 'Laptop not booting' }) title: string;
  @ApiProperty({ example: faker.string.numeric(4) }) employee_number: string;
  @ApiProperty({ example: personName() }) ticket_raised_by: string;
  @ApiProperty({ example: 'Software Engineer', description: 'Shown under the raiser name.' })
  ticket_raised_by_job_title: string;
  @ApiProperty({ example: isoDate(), nullable: true }) raised_on: string | null;
  @ApiProperty({ example: 'Medium' }) priority: string;
  @ApiProperty({ example: personName() }) assigned_to: string;
  @ApiProperty({ example: 'Not Escalated' }) escalation_reason: string;
  @ApiProperty({ example: '8 hours' }) expected_first_response_time: string;
  @ApiProperty({ example: '2 hours 37 minutes' }) actual_first_response_time: string;
  @ApiProperty({ example: '-' }) time_since_escalation_mfrt: string;
  @ApiProperty({ example: '2 days' }) expected_resolution_time: string;
  @ApiProperty({ example: '4 minutes' }) actual_resolution_time: string;
  @ApiProperty({ example: '-' }) time_since_escalation_mrt: string;
  @ApiProperty({ example: isoDate(), nullable: true }) closed_on: string | null;
  @ApiProperty({ example: 'Not Available' }) closed_by: string;
}

export class HelpdeskAllTicketsRowDTO extends HelpdeskTicketBaseRowDTO {
  @ApiProperty({ example: 'HDCAT0001 > TEST - IT Support' }) ticket_category: string;
  @ApiProperty({ example: 'On Hold' }) ticket_status: string;
  @ApiProperty({ example: '3 hours' }) on_hold_for: string;
  @ApiProperty({ example: 'Waiting for vendor' }) on_hold_reason: string;
  @ApiProperty({ example: isoDate(), nullable: true }) last_updated: string | null;
}

export class HelpdeskClosedTicketsRowDTO extends HelpdeskTicketBaseRowDTO {
  @ApiProperty({ example: 'Issue resolved' }) closing_reason: string;
  @ApiProperty({ example: 5, nullable: true }) csat_score: number | null;
  @ApiProperty({ example: 'Very Satisfied' }) csat_response: string;
}

export class HelpdeskAverageFirstResponseRowDTO {
  @ApiProperty({ example: 'TEST - IT Support' }) category_name: string;
  @ApiProperty({ example: '2 hours 37 minutes' }) average_first_response_time: string;
}

export class HelpdeskAverageResolutionRowDTO {
  @ApiProperty({ example: 'TEST - IT Support' }) category_name: string;
  @ApiProperty({ example: '4 minutes' }) average_resolution_time: string;
}

export class HelpdeskOnHoldStatsRowDTO {
  @ApiProperty({ example: 'TEST - Facilities' }) category_name: string;
  @ApiProperty({ example: '3 hours' }) average_on_hold_time: string;
  @ApiProperty({ example: 1 }) total_tickets_on_hold: number;
}

export class HelpdeskMonthlyTrendRowDTO {
  @ApiProperty({ example: 'December' }) month: string;
  @ApiProperty({ example: 2026 }) year: number;
  @ApiProperty({ example: 0 }) total_high_priority_tickets_created: number;
  @ApiProperty({ example: 6 }) total_medium_priority_tickets_created: number;
  @ApiProperty({ example: 0 }) total_low_priority_tickets_created: number;
  @ApiProperty({ example: 0 }) total_no_priority_tickets_created: number;
}

/** Status × priority counts (Open/In Progress/On Hold/Closed × High/Medium/Low/No Priority). */
export class HelpdeskTicketAggregateCountsDTO {
  @ApiProperty({ example: 0 }) open_high_priority: number;
  @ApiProperty({ example: 2 }) open_medium_priority: number;
  @ApiProperty({ example: 0 }) open_low_priority: number;
  @ApiProperty({ example: 0 }) open_no_priority: number;
  @ApiProperty({ example: 0 }) in_progress_high_priority: number;
  @ApiProperty({ example: 0 }) in_progress_medium_priority: number;
  @ApiProperty({ example: 0 }) in_progress_low_priority: number;
  @ApiProperty({ example: 0 }) in_progress_no_priority: number;
  @ApiProperty({ example: 0 }) on_hold_high_priority: number;
  @ApiProperty({ example: 2 }) on_hold_medium_priority: number;
  @ApiProperty({ example: 0 }) on_hold_low_priority: number;
  @ApiProperty({ example: 0 }) on_hold_no_priority: number;
  @ApiProperty({ example: 0 }) closed_high_priority: number;
  @ApiProperty({ example: 2 }) closed_medium_priority: number;
  @ApiProperty({ example: 0 }) closed_low_priority: number;
  @ApiProperty({ example: 0 }) closed_no_priority: number;
  @ApiProperty({ example: 6 }) total_ticket: number;
}

export class HelpdeskAggregatesByAssigneeRowDTO extends HelpdeskTicketAggregateCountsDTO {
  @ApiProperty({ example: faker.string.numeric(4) }) assignee_employee_number: string;
  @ApiProperty({ example: personName() }) assignee_name: string;
  @ApiProperty({ example: 'IT Admin' }) assignee_job_title: string;
}

export class HelpdeskAggregatesByCategoryRowDTO extends HelpdeskTicketAggregateCountsDTO {
  @ApiProperty({ example: 'TEST - IT Support' }) category_name: string;
}

// ---------------------------------------------------------------------------
// Paginated responses
// ---------------------------------------------------------------------------

class HelpdeskReportPageBase {
  @ApiProperty({ example: 6 }) total: number;
  @ApiProperty({ example: 1 }) page: number;
  @ApiProperty({ example: 10 }) limit: number;
  @ApiProperty({ example: 1 }) pages: number;
}

/** Generic page returned by the report service; narrowed per endpoint in Swagger. */
export interface HelpdeskReportPage {
  list: Record<string, string | number | null>[];
  total: number;
  page: number;
  limit: number;
  pages: number;
}

const FOUND = 'Record successfully found.';

export class HelpdeskAllTicketsPage extends HelpdeskReportPageBase {
  @ApiProperty({ type: [HelpdeskAllTicketsRowDTO] }) list: HelpdeskAllTicketsRowDTO[];
}
export class HelpdeskClosedTicketsPage extends HelpdeskReportPageBase {
  @ApiProperty({ type: [HelpdeskClosedTicketsRowDTO] }) list: HelpdeskClosedTicketsRowDTO[];
}
export class HelpdeskAverageFirstResponsePage extends HelpdeskReportPageBase {
  @ApiProperty({ type: [HelpdeskAverageFirstResponseRowDTO] })
  list: HelpdeskAverageFirstResponseRowDTO[];
}
export class HelpdeskAverageResolutionPage extends HelpdeskReportPageBase {
  @ApiProperty({ type: [HelpdeskAverageResolutionRowDTO] })
  list: HelpdeskAverageResolutionRowDTO[];
}
export class HelpdeskOnHoldStatsPage extends HelpdeskReportPageBase {
  @ApiProperty({ type: [HelpdeskOnHoldStatsRowDTO] }) list: HelpdeskOnHoldStatsRowDTO[];
}
export class HelpdeskMonthlyTrendPage extends HelpdeskReportPageBase {
  @ApiProperty({ type: [HelpdeskMonthlyTrendRowDTO] }) list: HelpdeskMonthlyTrendRowDTO[];
}
export class HelpdeskAggregatesByAssigneePage extends HelpdeskReportPageBase {
  @ApiProperty({ type: [HelpdeskAggregatesByAssigneeRowDTO] })
  list: HelpdeskAggregatesByAssigneeRowDTO[];
}
export class HelpdeskAggregatesByCategoryPage extends HelpdeskReportPageBase {
  @ApiProperty({ type: [HelpdeskAggregatesByCategoryRowDTO] })
  list: HelpdeskAggregatesByCategoryRowDTO[];
}

export class HelpdeskAllTicketsResponseDTO extends PaginatedResponseDTO {
  @ApiProperty({ type: HelpdeskAllTicketsPage }) declare response: HelpdeskAllTicketsPage;
  @ApiProperty({ example: FOUND }) declare message: string;
}
export class HelpdeskClosedTicketsResponseDTO extends PaginatedResponseDTO {
  @ApiProperty({ type: HelpdeskClosedTicketsPage }) declare response: HelpdeskClosedTicketsPage;
  @ApiProperty({ example: FOUND }) declare message: string;
}
export class HelpdeskAverageFirstResponseResponseDTO extends PaginatedResponseDTO {
  @ApiProperty({ type: HelpdeskAverageFirstResponsePage })
  declare response: HelpdeskAverageFirstResponsePage;
  @ApiProperty({ example: FOUND }) declare message: string;
}
export class HelpdeskAverageResolutionResponseDTO extends PaginatedResponseDTO {
  @ApiProperty({ type: HelpdeskAverageResolutionPage })
  declare response: HelpdeskAverageResolutionPage;
  @ApiProperty({ example: FOUND }) declare message: string;
}
export class HelpdeskOnHoldStatsResponseDTO extends PaginatedResponseDTO {
  @ApiProperty({ type: HelpdeskOnHoldStatsPage }) declare response: HelpdeskOnHoldStatsPage;
  @ApiProperty({ example: FOUND }) declare message: string;
}
export class HelpdeskMonthlyTrendResponseDTO extends PaginatedResponseDTO {
  @ApiProperty({ type: HelpdeskMonthlyTrendPage }) declare response: HelpdeskMonthlyTrendPage;
  @ApiProperty({ example: FOUND }) declare message: string;
}
export class HelpdeskAggregatesByAssigneeResponseDTO extends PaginatedResponseDTO {
  @ApiProperty({ type: HelpdeskAggregatesByAssigneePage })
  declare response: HelpdeskAggregatesByAssigneePage;
  @ApiProperty({ example: FOUND }) declare message: string;
}
export class HelpdeskAggregatesByCategoryResponseDTO extends PaginatedResponseDTO {
  @ApiProperty({ type: HelpdeskAggregatesByCategoryPage })
  declare response: HelpdeskAggregatesByCategoryPage;
  @ApiProperty({ example: FOUND }) declare message: string;
}

// ---------------------------------------------------------------------------
// Catalog and filter options
// ---------------------------------------------------------------------------

export class HelpdeskReportCatalogRequestDTO extends PaginationRequestDTO {}

export class HelpdeskReportCatalogItemDTO {
  @ApiProperty({ enum: HelpdeskReportType, example: HelpdeskReportType.ALL_TICKETS })
  type: HelpdeskReportType;
  @ApiProperty({ example: 'All Tickets' }) title: string;
  @ApiProperty({ example: 'All tickets raised in the selected period.' }) description: string;
  @ApiProperty({ example: 'Raised On', nullable: true, description: 'null: no date filter.' })
  date_filter_label: string | null;
  @ApiProperty({
    type: [String],
    example: ['date_preset', 'date_range', 'status', 'category_ids', 'priority', 'search'],
  })
  filters: string[];
  @ApiProperty({ type: [String], example: ['Ticket Number', 'Title', 'Ticket Category'] })
  columns: string[];
  @ApiProperty({
    example: false,
    description: 'True when the report has no filters and runs as soon as it is opened.',
  })
  auto_run: boolean;
  @ApiProperty({
    example: false,
    description: 'True for reports that can only be downloaded (POST {type}/exports).',
  })
  export_only: boolean;
  @ApiProperty({ example: true, description: 'Whether the report can be scheduled by email.' })
  schedulable: boolean;
}

export class HelpdeskReportCatalogPage extends HelpdeskReportPageBase {
  @ApiProperty({ type: [HelpdeskReportCatalogItemDTO] }) list: HelpdeskReportCatalogItemDTO[];
}

export class HelpdeskReportCatalogResponseDTO extends PaginatedResponseDTO {
  @ApiProperty({ type: HelpdeskReportCatalogPage }) declare response: HelpdeskReportCatalogPage;
  @ApiProperty({ example: FOUND }) declare message: string;
}

export class HelpdeskFilterOptionDTO {
  @ApiProperty({ example: faker.string.uuid() }) id: string;
  @ApiProperty({ example: 'TEST - IT Support' }) label: string;
}

export class HelpdeskReportFilterOptionsDTO {
  @ApiProperty({
    type: [HelpdeskFilterOptionDTO],
    example: [{ id: HelpdeskDatePreset.LAST_7_DAYS, label: 'Last 7 days' }],
  })
  datePresets: HelpdeskFilterOptionDTO[];
  @ApiProperty({
    type: [HelpdeskFilterOptionDTO],
    example: [{ id: HelpdeskTicketStatus.OPEN, label: 'Open' }],
  })
  statuses: HelpdeskFilterOptionDTO[];
  @ApiProperty({
    type: [HelpdeskFilterOptionDTO],
    example: [{ id: faker.string.uuid(), label: 'TEST - IT Support' }],
  })
  categories: HelpdeskFilterOptionDTO[];
  @ApiProperty({
    type: [HelpdeskFilterOptionDTO],
    example: [{ id: HelpdeskTicketPriority.NA, label: 'NA' }],
  })
  priorities: HelpdeskFilterOptionDTO[];
  @ApiProperty({
    type: [HelpdeskFilterOptionDTO],
    example: [{ id: faker.string.uuid(), label: 'Issue resolved' }],
  })
  closingReasons: HelpdeskFilterOptionDTO[];
}

export class HelpdeskReportFilterOptionsResponseDTO extends SuccessResponseDTO {
  @ApiProperty({ type: HelpdeskReportFilterOptionsDTO })
  declare response: HelpdeskReportFilterOptionsDTO;
  @ApiProperty({ example: FOUND }) declare message: string;
}
