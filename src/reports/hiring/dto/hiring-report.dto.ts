import { faker } from '@faker-js/faker';
import { ApiProperty, ApiPropertyOptional, IntersectionType } from '@nestjs/swagger';
import {
  IsEnum,
  IsIn,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  Validate,
  ValidateIf,
} from 'class-validator';
import type { RequiredPermission } from 'src/auth/auth.decorators';
import {
  PaginatedResponseDTO,
  PaginationRequestDTO,
  SuccessResponseDTO,
  ToDateNotBeforeFromDateConstraint,
} from 'src/common/classes/pagination.dto';
import { MODULE_NAME, RolePermissionType } from 'src/common/enum';

/** Module code stored on hiring exports, views and schedules. */
export const REPORT_MODULE_HIRING = 'HIRING';

/** Permission for every hiring insight API (HRMS Recruitment > View). */
export const HIRING_REPORT_PERMISSION: RequiredPermission = {
  module: MODULE_NAME.RECRUITMENT,
  action: RolePermissionType.VIEW_RECRUITMENT,
};

// ---------------------------------------------------------------------------
// Enum-like values
// ---------------------------------------------------------------------------

/** Left navigation groups of Hire > Home > Insights. */
export enum HiringInsightSection {
  SOURCING_EFFICIENCY = 'SOURCING_EFFICIENCY',
  ORGANIZATION_METRICS = 'ORGANIZATION_METRICS',
  RECRUITER_PERFORMANCE = 'RECRUITER_PERFORMANCE',
  CANDIDATES = 'CANDIDATES',
}

export const HIRING_SECTION_LABELS: Record<HiringInsightSection, string> = {
  SOURCING_EFFICIENCY: 'Sourcing Efficiency',
  ORGANIZATION_METRICS: 'Organization Metrics',
  RECRUITER_PERFORMANCE: 'Recruiter Performance',
  CANDIDATES: 'Candidates',
};

/** Every insight, in the order of the left navigation. */
export enum HiringInsightType {
  APPLICATIONS_FROM_SOURCES = 'applications-from-sources',
  SOURCE_TO_HIRE_CONVERSION = 'source-to-hire-conversion',
  DIRECT_REJECTS_FROM_SOURCING_STAGE = 'direct-rejects-from-sourcing-stage',
  CAREER_SITES_TRAFFIC = 'career-sites-traffic',
  TIME_TO_HIRE = 'time-to-hire',
  OPEN_POSITIONS = 'open-positions',
  HIRED_POSITIONS = 'hired-positions',
  OFFER_ACCEPTANCE_RATE = 'offer-acceptance-rate',
  RECRUITMENT_FUNNEL = 'recruitment-funnel',
  CANDIDATE_PIPELINE_MOVEMENT = 'candidate-pipeline-movement',
  REFERRALS = 'referrals',
  POSITIONS_CLOSED = 'positions-closed',
  RECRUITER_EFFORT = 'recruiter-effort',
  INDIVIDUAL_RECRUITER_REPORT = 'individual-recruiter-report',
  TIME_SPENT_AT_EACH_STAGE = 'time-spent-at-each-stage',
  JOBS_WITH_NO_ACTIVITY = 'jobs-with-no-activity',
  PANEL_MEMBERS_ACTIVITY = 'panel-members-activity',
  STAGES_WHERE_CANDIDATES_WERE_ARCHIVED = 'stages-where-candidates-were-archived',
  CANDIDATES_ARCHIVED_REASONS = 'candidates-archived-reasons',
  CANDIDATE_SURVEY = 'candidate-survey',
}

/**
 * Date range presets. A preset is resolved when the insight runs, so a saved
 * view or schedule keeps covering the latest period. Insights with a date
 * filter default to LAST_3_MONTHS.
 */
export enum HiringDatePreset {
  LAST_7_DAYS = 'LAST_7_DAYS',
  LAST_30_DAYS = 'LAST_30_DAYS',
  LAST_3_MONTHS = 'LAST_3_MONTHS',
  LAST_6_MONTHS = 'LAST_6_MONTHS',
  LAST_1_YEAR = 'LAST_1_YEAR',
  CUSTOM = 'CUSTOM',
}

export const HIRING_DATE_PRESET_LABELS: Record<HiringDatePreset, string> = {
  LAST_7_DAYS: 'Last 7 days',
  LAST_30_DAYS: 'Last 30 days',
  LAST_3_MONTHS: 'Last 3 months',
  LAST_6_MONTHS: 'Last 6 months',
  LAST_1_YEAR: 'Last 1 year',
  CUSTOM: 'Custom Range',
};

/** Filter names an insight can accept (see the catalog's `filters`). */
export type HiringFilterKey =
  'date_range' | 'department_ids' | 'job_listing_ids' | 'recruiter_ids' | 'sources' | 'search';

export type HiringChartKind = 'donut' | 'bar' | 'stacked_bar' | 'funnel' | 'line';
export type HiringValueFormat = 'count' | 'percent' | 'days';

const UUID = '[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}';
const CSV_UUIDS = new RegExp(`^${UUID}(,${UUID})*$`);
const CSV_INTS = /^\d{1,9}(,\d{1,9})*$/;
const ISO_DATE = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;

// ---------------------------------------------------------------------------
// Requests
// ---------------------------------------------------------------------------

/**
 * Filters shared by the hiring insights. Each insight accepts only the
 * filters listed in its catalog entry (GET /reports/hiring); others are
 * rejected. Multi-select filters are comma-separated.
 */
export class HiringReportFiltersDTO {
  @ApiPropertyOptional({
    enum: HiringDatePreset,
    description:
      'Date range preset, resolved in the report time zone when the insight runs. Use CUSTOM (or omit) with from_date/to_date. Without any date, insights cover the last 3 months.',
    example: HiringDatePreset.LAST_3_MONTHS,
  })
  @IsOptional()
  @IsEnum(HiringDatePreset)
  date_preset?: HiringDatePreset;

  @ApiPropertyOptional({
    description:
      'Inclusive start date (YYYY-MM-DD). The date filtered depends on the insight (catalog `date_filter_label`): Applied On, Hired On, Offered On, ...',
    example: '2026-09-21',
  })
  @IsOptional()
  @Matches(ISO_DATE, { message: 'from_date must be a valid date in YYYY-MM-DD format' })
  from_date?: string;

  @ApiPropertyOptional({
    description: 'Inclusive end date (YYYY-MM-DD); not before from_date.',
    example: '2026-12-21',
  })
  @IsOptional()
  @Matches(ISO_DATE, { message: 'to_date must be a valid date in YYYY-MM-DD format' })
  @ValidateIf((o: HiringReportFiltersDTO) => !!o.from_date && !!o.to_date)
  @Validate(ToDateNotBeforeFromDateConstraint)
  to_date?: string;

  @ApiPropertyOptional({
    description:
      'Comma-separated department ids from GET /reports/hiring/filters (job department).',
    example: '3,7',
  })
  @IsOptional()
  @Matches(CSV_INTS, { message: 'department_ids must be a comma-separated list of ids' })
  department_ids?: string;

  @ApiPropertyOptional({
    description: 'Comma-separated job listing ids (UUID) from GET /reports/hiring/filters.',
    example: faker.string.uuid(),
  })
  @IsOptional()
  @Matches(CSV_UUIDS, { message: 'job_listing_ids must be a comma-separated list of UUIDs' })
  job_listing_ids?: string;

  @ApiPropertyOptional({
    description:
      'Comma-separated recruiter user ids (UUID) from GET /reports/hiring/filters. Required by the Individual Recruiter Report.',
    example: faker.string.uuid(),
  })
  @IsOptional()
  @Matches(CSV_UUIDS, { message: 'recruiter_ids must be a comma-separated list of UUIDs' })
  recruiter_ids?: string;

  @ApiPropertyOptional({
    description:
      'Comma-separated source names (the "Source" dropdown), as listed by GET /reports/hiring/filters. Case-insensitive.',
    example: 'Naukri Job Posts,Linkedin',
  })
  @IsOptional()
  @IsString()
  @MaxLength(1000)
  @Matches(/^[^,]+(,[^,]+)*$/, { message: 'sources must be a comma-separated list of names' })
  sources?: string;

  @ApiPropertyOptional({
    description:
      'Case-insensitive partial match on the text shown in the statistics table (source, job, recruiter, candidate, ...).',
    example: 'naukri',
  })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  search?: string;
}

/** Run an insight: filters plus table pagination (limit max 500) and column choice. */
export class HiringReportRequestDTO extends IntersectionType(
  PaginationRequestDTO,
  HiringReportFiltersDTO,
) {
  @ApiPropertyOptional({
    description:
      'Comma-separated column keys to return, in display order (see GET /reports/hiring/{type}/columns). Default: all.',
    example: 'source,source_category,sourced,hired',
  })
  @IsOptional()
  @Matches(/^[a-z0-9_]+(,[a-z0-9_]+)*$/, {
    message: 'columns must be a comma-separated list of column keys',
  })
  columns?: string;

  @ApiPropertyOptional({
    enum: ['true', 'false'],
    default: 'true',
    description:
      'Set to false to skip the chart and highlights (e.g. when only paging the statistics table).',
  })
  @IsOptional()
  @IsIn(['true', 'false'])
  insights?: 'true' | 'false';
}

export class HiringReportCatalogRequestDTO extends PaginationRequestDTO {}

// ---------------------------------------------------------------------------
// Insight responses
// ---------------------------------------------------------------------------

const FOUND = 'Record successfully found.';

export class HiringColumnDTO {
  @ApiProperty({ example: 'sourced' }) key: string;
  @ApiProperty({ example: 'Sourced' }) label: string;
  @ApiProperty({ example: 'count', description: 'text, date, count, number, percent, days' })
  kind: string;
}

export class HiringChartSeriesDTO {
  @ApiProperty({ example: 'sourced', description: 'Key of the value in each data point.' })
  key: string;
  @ApiProperty({ example: 'Sourced', description: 'Toggle / legend label.' }) label: string;
}

export class HiringChartDTO {
  @ApiProperty({ enum: ['donut', 'bar', 'stacked_bar', 'funnel', 'line'], example: 'donut' })
  kind: HiringChartKind;
  @ApiProperty({ example: 'Applications from sources' }) title: string;
  @ApiProperty({
    example: 'source',
    description: 'Key of the category (slice / bar / x-axis label) in each data point.',
  })
  category_key: string;
  @ApiProperty({
    type: [HiringChartSeriesDTO],
    description:
      'Value series. Donuts with several series (e.g. Sourced / Hired) show one at a time, as a toggle.',
    example: [
      { key: 'sourced', label: 'Sourced' },
      { key: 'hired', label: 'Hired' },
    ],
  })
  series: HiringChartSeriesDTO[];
  @ApiProperty({ enum: ['count', 'percent', 'days'], example: 'count' })
  value_format: HiringValueFormat;
  @ApiProperty({
    type: 'array',
    items: { type: 'object' },
    example: [
      { source: 'Naukri Job Posts', sourced: 339, hired: 0 },
      { source: 'General', sourced: 94, hired: 0 },
      { source: 'Linkedin', sourced: 16, hired: 0 },
      { source: 'Indeed Job Posts', sourced: 1, hired: 0 },
    ],
  })
  data: Record<string, string | number | null>[];
}

export class HiringHighlightDTO {
  @ApiProperty({ example: 'most_sourced_from' }) key: string;
  @ApiProperty({ example: 'Most sourced from' }) label: string;
  @ApiProperty({ example: 339, nullable: true, oneOf: [{ type: 'number' }, { type: 'string' }] })
  value: number | string | null;
  @ApiProperty({ example: '339 candidates sourced from Naukri Job Posts' }) text: string;
}

export class HiringInsightsDTO {
  @ApiProperty({ type: HiringChartDTO, nullable: true }) chart: HiringChartDTO | null;
  @ApiProperty({ type: [HiringHighlightDTO] }) highlights: HiringHighlightDTO[];
}

export class HiringPeriodDTO {
  @ApiProperty({ example: '2026-09-22' }) from_date: string;
  @ApiProperty({ example: '2026-12-21' }) to_date: string;
}

export class HiringInsightPageDTO {
  @ApiProperty({ enum: HiringInsightType, example: HiringInsightType.APPLICATIONS_FROM_SOURCES })
  type: HiringInsightType;
  @ApiProperty({ example: 'Applications from sources' }) title: string;
  @ApiProperty({ enum: HiringInsightSection, example: HiringInsightSection.SOURCING_EFFICIENCY })
  section: HiringInsightSection;
  @ApiProperty({
    type: HiringPeriodDTO,
    nullable: true,
    description: 'Resolved date range; null for insights without a date filter.',
  })
  period: HiringPeriodDTO | null;
  @ApiProperty({ example: new Date().toISOString(), description: 'When the data was read.' })
  generated_at: string;
  @ApiProperty({
    type: HiringInsightsDTO,
    nullable: true,
    description: 'Chart and highlights over all matching rows; null when insights=false.',
  })
  insights: HiringInsightsDTO | null;
  @ApiProperty({ type: [HiringColumnDTO], description: 'Statistics table columns, in order.' })
  columns: HiringColumnDTO[];
  @ApiProperty({
    type: 'array',
    items: { type: 'object' },
    description: 'Statistics table rows (column keys as in `columns`).',
    example: [
      {
        source: 'Naukri Job Posts',
        source_category: 'Job Boards',
        sourced: 339,
        hired: 0,
        hired_conversion_percent: 0,
        rejection_percent: 5.9,
      },
    ],
  })
  list: Record<string, string | number | null>[];
  @ApiProperty({ example: 4 }) total: number;
  @ApiProperty({ example: 1 }) page: number;
  @ApiProperty({ example: 10 }) limit: number;
  @ApiProperty({ example: 1 }) pages: number;
}

export class HiringInsightResponseDTO extends PaginatedResponseDTO {
  @ApiProperty({ type: HiringInsightPageDTO }) declare response: HiringInsightPageDTO;
  @ApiProperty({ example: FOUND }) declare message: string;
}

/** What the service returns for one insight run. */
export type HiringInsightPage = Omit<HiringInsightPageDTO, 'insights'> & {
  insights: HiringInsightsDTO | null;
};

// ---------------------------------------------------------------------------
// Catalog and filter options
// ---------------------------------------------------------------------------

export class HiringCatalogItemDTO {
  @ApiProperty({ enum: HiringInsightType, example: HiringInsightType.APPLICATIONS_FROM_SOURCES })
  type: HiringInsightType;
  @ApiProperty({ example: 'Applications from sources' }) title: string;
  @ApiProperty({ example: 'Candidates added from each source and how many were hired.' })
  description: string;
  @ApiProperty({ enum: HiringInsightSection, example: HiringInsightSection.SOURCING_EFFICIENCY })
  section: HiringInsightSection;
  @ApiProperty({ example: 'Sourcing Efficiency' }) section_label: string;
  @ApiProperty({ example: true }) available: boolean;
  @ApiProperty({ example: null, nullable: true, type: String }) unavailable_reason: string | null;
  @ApiProperty({ example: 'Applied On', nullable: true, type: String }) date_filter_label:
    string | null;
  @ApiProperty({
    type: [String],
    example: ['date_range', 'department_ids', 'job_listing_ids', 'sources', 'search'],
  })
  filters: string[];
  @ApiProperty({ type: [String], example: [] }) required_filters: string[];
  @ApiProperty({ enum: ['donut', 'bar', 'stacked_bar', 'funnel', 'line'], example: 'donut' })
  chart_kind: HiringChartKind | null;
  @ApiProperty({ type: [String], example: ['Source', 'Source Category', 'Sourced', 'Hired'] })
  columns: string[];
  @ApiProperty({ example: true }) schedulable: boolean;
}

export class HiringCatalogPageDTO {
  @ApiProperty({ type: [HiringCatalogItemDTO] }) list: HiringCatalogItemDTO[];
  @ApiProperty({ example: 20 }) total: number;
  @ApiProperty({ example: 1 }) page: number;
  @ApiProperty({ example: 50 }) limit: number;
  @ApiProperty({ example: 1 }) pages: number;
}

export class HiringCatalogResponseDTO extends PaginatedResponseDTO {
  @ApiProperty({ type: HiringCatalogPageDTO }) declare response: HiringCatalogPageDTO;
  @ApiProperty({ example: FOUND }) declare message: string;
}

export class HiringFilterOptionDTO {
  @ApiProperty({ example: faker.string.uuid() }) id: string;
  @ApiProperty({ example: 'Engineering' }) label: string;
}

export class HiringFilterOptionsDTO {
  @ApiProperty({
    type: [HiringFilterOptionDTO],
    example: [{ id: HiringDatePreset.LAST_3_MONTHS, label: 'Last 3 months' }],
  })
  datePresets: HiringFilterOptionDTO[];
  @ApiProperty({ type: [HiringFilterOptionDTO], example: [{ id: '3', label: 'Engineering' }] })
  departments: HiringFilterOptionDTO[];
  @ApiProperty({
    type: [HiringFilterOptionDTO],
    example: [{ id: faker.string.uuid(), label: 'Backend Engineer (JOB-0001)' }],
  })
  jobs: HiringFilterOptionDTO[];
  @ApiProperty({
    type: [HiringFilterOptionDTO],
    example: [{ id: faker.string.uuid(), label: faker.person.fullName() }],
  })
  recruiters: HiringFilterOptionDTO[];
  @ApiProperty({
    type: [HiringFilterOptionDTO],
    description: 'Source names; `id` is the value to send in `sources`.',
    example: [{ id: 'Naukri Job Posts', label: 'Naukri Job Posts' }],
  })
  sources: HiringFilterOptionDTO[];
}

export class HiringFilterOptionsResponseDTO extends SuccessResponseDTO {
  @ApiProperty({ type: HiringFilterOptionsDTO }) declare response: HiringFilterOptionsDTO;
  @ApiProperty({ example: FOUND }) declare message: string;
}
