import { faker } from '@faker-js/faker';
import { ApiProperty, ApiPropertyOptional, OmitType, PartialType } from '@nestjs/swagger';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsEnum,
  IsInt,
  IsOptional,
  IsString,
  IsTimeZone,
  IsUUID,
  Length,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateIf,
  IsObject,
} from 'class-validator';
import {
  PaginatedResponseDTO,
  PaginationRequestDTO,
  SuccessResponseDTO,
} from 'src/common/classes/pagination.dto';
import { ReportExportFormat } from './report-export-job.dto';

export enum ReportScheduleFrequency {
  DAILY = 'DAILY',
  WEEKLY = 'WEEKLY',
  MONTHLY = 'MONTHLY',
}

export enum ReportScheduleStatus {
  ACTIVE = 'ACTIVE',
  PAUSED = 'PAUSED',
}

export enum ReportScheduleRunStatus {
  RUNNING = 'RUNNING',
  SENT = 'SENT',
  FAILED = 'FAILED',
  SKIPPED = 'SKIPPED',
}

export const REPORT_SCHEDULE_LIMITS = {
  name_max: 150,
  email_subject_max: 50,
  email_note_max: 250,
  recipients_max: 50,
  cc_max: 50,
} as const;

const HH_MM = /^([01]\d|2[0-3]):[0-5]\d$/;
const RECIPIENT_EXAMPLE = [faker.string.uuid()];
const SCHEDULE_FILTERS_EXAMPLE = { status: 'PAID', department_ids: '3' };

// ---------------------------------------------------------------------------
// Requests
// ---------------------------------------------------------------------------

/** The "Create a Schedule" panel. */
export class CreateReportScheduleDTO {
  @ApiProperty({
    example: 'expense-claims',
    description: 'Report type of this module (see GET …/schedules/options or the module catalog).',
  })
  @IsString()
  @Length(1, 80)
  report_type: string;

  @ApiProperty({
    example: 'Expense Claim Report - Daily',
    maxLength: REPORT_SCHEDULE_LIMITS.name_max,
  })
  @IsString()
  @Length(1, REPORT_SCHEDULE_LIMITS.name_max)
  @Matches(/\S/, { message: 'name must not be blank' })
  name: string;

  @ApiProperty({ enum: ReportScheduleFrequency, example: ReportScheduleFrequency.DAILY })
  @IsEnum(ReportScheduleFrequency)
  frequency: ReportScheduleFrequency;

  @ApiProperty({ example: '00:00', description: 'Local send time, 24h HH:mm.' })
  @Matches(HH_MM, { message: 'run_time must be HH:mm (24h)' })
  run_time: string;

  @ApiProperty({ example: 'Asia/Kolkata', description: 'IANA time zone.' })
  @IsTimeZone()
  time_zone: string;

  @ApiPropertyOptional({
    example: 1,
    minimum: 0,
    maximum: 6,
    description:
      '0 = Sunday ... 6 = Saturday. WEEKLY: the day to send (or use days_of_week). MONTHLY with week_of_month: the weekday, e.g. the first Monday.',
  })
  @ValidateIf(
    (o: CreateReportScheduleDTO) =>
      o.day_of_week !== undefined ||
      (o.frequency === ReportScheduleFrequency.WEEKLY && !o.days_of_week?.length) ||
      (o.frequency === ReportScheduleFrequency.MONTHLY && o.week_of_month !== undefined),
  )
  @IsInt()
  @Min(0)
  @Max(6)
  day_of_week?: number;

  @ApiPropertyOptional({
    type: [Number],
    example: [1, 3, 5],
    description:
      'WEEKLY: the days to send (M T W T F S S picker), 0 = Sunday ... 6 = Saturday. Takes precedence over day_of_week.',
  })
  @IsOptional()
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(7)
  @IsInt({ each: true })
  @Min(0, { each: true })
  @Max(6, { each: true })
  days_of_week?: number[];

  @ApiPropertyOptional({
    example: 1,
    minimum: 1,
    maximum: 5,
    description:
      'MONTHLY "Send on": 1 = First, 2 = Second, 3 = Third, 4 = Fourth, 5 = Last, with day_of_week as the Day. Omit for "Custom Date" (day_of_month).',
  })
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(5)
  week_of_month?: number;

  @ApiPropertyOptional({
    example: 1,
    minimum: 1,
    maximum: 31,
    description:
      'MONTHLY "Custom Date" (required unless week_of_month is given). Months shorter than this use their last day.',
  })
  @ValidateIf(
    (o: CreateReportScheduleDTO) =>
      o.day_of_month !== undefined ||
      (o.frequency === ReportScheduleFrequency.MONTHLY && o.week_of_month === undefined),
  )
  @IsInt()
  @Min(1)
  @Max(31)
  day_of_month?: number;

  @ApiProperty({
    type: [String],
    example: RECIPIENT_EXAMPLE,
    description: 'Employee user ids of your company (GET /reports/expenses/schedules/recipients).',
  })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(REPORT_SCHEDULE_LIMITS.recipients_max)
  @IsUUID('all', { each: true })
  recipient_user_ids: string[];

  @ApiPropertyOptional({ type: [String], example: [], description: 'Employees to CC.' })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(REPORT_SCHEDULE_LIMITS.cc_max)
  @IsUUID('all', { each: true })
  cc_user_ids?: string[];

  @ApiProperty({
    example: 'Email report scheduled',
    maxLength: REPORT_SCHEDULE_LIMITS.email_subject_max,
  })
  @IsString()
  @Length(1, REPORT_SCHEDULE_LIMITS.email_subject_max)
  @Matches(/\S/, { message: 'email_subject must not be blank' })
  email_subject: string;

  @ApiPropertyOptional({
    example: 'Please review the attached report.',
    maxLength: REPORT_SCHEDULE_LIMITS.email_note_max,
  })
  @IsOptional()
  @IsString()
  @MaxLength(REPORT_SCHEDULE_LIMITS.email_note_max)
  email_note?: string;

  @ApiPropertyOptional({
    enum: ReportExportFormat,
    example: ReportExportFormat.XLSX,
    default: 'xlsx',
  })
  @IsOptional()
  @IsEnum(ReportExportFormat)
  format?: ReportExportFormat;

  @ApiPropertyOptional({
    example: SCHEDULE_FILTERS_EXAMPLE,
    description:
      'Report filters. A date range is optional: without one each run covers all dates the report would otherwise include.',
  })
  @IsOptional()
  @IsObject()
  filters?: Record<string, unknown>;

  @ApiPropertyOptional({
    type: [String],
    example: ['employee_number', 'employee_name', 'claim_number', 'total_amount'],
  })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(100)
  @Matches(/^[a-z0-9_]+$/, { each: true, message: 'each column must be a column key' })
  columns?: string[];

  @ApiPropertyOptional({
    example: faker.string.uuid(),
    description:
      'Saved view to schedule; its filters/columns are used unless filters/columns are given.',
  })
  @IsOptional()
  @IsUUID()
  report_saved_view_id?: string;
}

/** "Edit Schedule": any subset; status pauses or resumes it. */
export class UpdateReportScheduleDTO extends PartialType(
  OmitType(CreateReportScheduleDTO, ['report_type'] as const),
) {
  @ApiPropertyOptional({ enum: ReportScheduleStatus, example: ReportScheduleStatus.PAUSED })
  @IsOptional()
  @IsEnum(ReportScheduleStatus)
  status?: ReportScheduleStatus;
}

export class ReportScheduleListRequestDTO extends PaginationRequestDTO {
  @ApiPropertyOptional({ example: 'expense-claims' })
  @IsOptional()
  @IsString()
  @MaxLength(80)
  report_type?: string;

  @ApiPropertyOptional({ enum: ReportScheduleFrequency, example: ReportScheduleFrequency.DAILY })
  @IsOptional()
  @IsEnum(ReportScheduleFrequency)
  frequency?: ReportScheduleFrequency;

  @ApiPropertyOptional({ enum: ReportScheduleStatus, example: ReportScheduleStatus.ACTIVE })
  @IsOptional()
  @IsEnum(ReportScheduleStatus)
  status?: ReportScheduleStatus;
}

export class ReportScheduleRunListRequestDTO extends PaginationRequestDTO {
  @ApiPropertyOptional({ enum: ReportScheduleRunStatus, example: ReportScheduleRunStatus.SENT })
  @IsOptional()
  @IsEnum(ReportScheduleRunStatus)
  status?: ReportScheduleRunStatus;
}

/** Employee picker for Recipients / CC: search by name, number or email. */
export class ReportScheduleRecipientRequestDTO extends PaginationRequestDTO {}

// ---------------------------------------------------------------------------
// Responses
// ---------------------------------------------------------------------------

export class ReportScheduleOptionDTO {
  @ApiProperty({ example: 'DAILY' }) value: string;
  @ApiProperty({ example: 'Daily' }) label: string;
}

export class ReportScheduleNumberOptionDTO {
  @ApiProperty({ example: 1 }) value: number;
  @ApiProperty({ example: 'Monday' }) label: string;
}

export class ReportScheduleTimeZoneDTO {
  @ApiProperty({ example: 'Asia/Kolkata' }) value: string;
  @ApiProperty({ example: '(UTC+05:30) Asia/Kolkata' }) label: string;
  @ApiProperty({ example: 330, description: 'Current UTC offset in minutes.' })
  offset_minutes: number;
}

export class ReportScheduleReportOptionDTO {
  @ApiProperty({ example: 'expense-claims' })
  report_type: string;
  @ApiProperty({ example: 'Expense Claim Report' }) title: string;
  @ApiProperty({ example: 'Claims that are submitted by employees in a given time range.' })
  description: string;
  @ApiProperty({ example: 'Expense Claim Report - Daily' }) default_schedule_name: string;
  @ApiProperty({
    type: [String],
    example: ['xlsx', 'pdf'],
    description: 'Formats this report can be sent in.',
  })
  formats: string[];
}

export class ReportScheduleDefaultsDTO {
  @ApiProperty({ example: 'DAILY' }) frequency: string;
  @ApiProperty({ example: '00:00' }) run_time: string;
  @ApiProperty({ example: 'Asia/Kolkata' }) time_zone: string;
  @ApiProperty({ example: 'xlsx' }) format: string;
  @ApiProperty({ example: 'Email report scheduled' }) email_subject: string;
  @ApiProperty({ example: 1 }) day_of_week: number;
  @ApiProperty({ type: [Number], example: [1] }) days_of_week: number[];
  @ApiProperty({ example: 1 }) week_of_month: number;
  @ApiProperty({ example: 1 }) day_of_month: number;
}

/** Everything the "Create a Schedule" panel needs to render. */
export class ReportScheduleOptionsDTO {
  @ApiProperty({ type: [ReportScheduleReportOptionDTO] })
  reports: ReportScheduleReportOptionDTO[];
  @ApiProperty({
    type: [ReportScheduleOptionDTO],
    example: [
      { value: 'DAILY', label: 'Daily' },
      { value: 'WEEKLY', label: 'Weekly' },
      { value: 'MONTHLY', label: 'Monthly' },
    ],
  })
  frequencies: ReportScheduleOptionDTO[];
  @ApiProperty({
    type: [ReportScheduleOptionDTO],
    example: [
      { value: '00:00', label: '12:00 AM' },
      { value: '00:30', label: '12:30 AM' },
    ],
  })
  times: ReportScheduleOptionDTO[];
  @ApiProperty({ type: [ReportScheduleTimeZoneDTO] }) time_zones: ReportScheduleTimeZoneDTO[];
  @ApiProperty({
    type: [ReportScheduleNumberOptionDTO],
    example: [
      { value: 0, label: 'Sunday' },
      { value: 1, label: 'Monday' },
    ],
  })
  days_of_week: ReportScheduleNumberOptionDTO[];
  @ApiProperty({
    type: [ReportScheduleNumberOptionDTO],
    example: [
      { value: 1, label: '1st' },
      { value: 31, label: '31st (or last day)' },
    ],
  })
  days_of_month: ReportScheduleNumberOptionDTO[];
  @ApiProperty({
    type: [ReportScheduleNumberOptionDTO],
    description: 'Monthly "Send on" (week_of_month); "Custom Date" uses days_of_month instead.',
    example: [
      { value: 1, label: 'First' },
      { value: 5, label: 'Last' },
    ],
  })
  weeks_of_month: ReportScheduleNumberOptionDTO[];
  @ApiProperty({
    type: [ReportScheduleOptionDTO],
    example: [
      { value: 'xlsx', label: 'Excel (XLSX)' },
      { value: 'pdf', label: 'PDF' },
    ],
  })
  formats: ReportScheduleOptionDTO[];
  @ApiProperty({ example: REPORT_SCHEDULE_LIMITS }) limits: typeof REPORT_SCHEDULE_LIMITS;
  @ApiProperty({ type: ReportScheduleDefaultsDTO }) defaults: ReportScheduleDefaultsDTO;
}

export class ReportScheduleOptionsResponseDTO extends SuccessResponseDTO {
  @ApiProperty({ type: ReportScheduleOptionsDTO }) declare response: ReportScheduleOptionsDTO;
  @ApiProperty({ example: 'Record successfully found.' }) declare message: string;
}

export class ReportScheduleRecipientDTO {
  @ApiProperty({ example: faker.string.uuid() }) user_id: string;
  @ApiProperty({ example: '30153' }) employee_number: string;
  @ApiProperty({ example: 'Tarun Basak' }) name: string;
  @ApiProperty({ example: 'tarun@example.com', nullable: true }) email: string | null;
}

export class ReportScheduleRecipientPage {
  @ApiProperty({ type: [ReportScheduleRecipientDTO] }) list: ReportScheduleRecipientDTO[];
  @ApiProperty({ example: 1 }) total: number;
  @ApiProperty({ example: 1 }) page: number;
  @ApiProperty({ example: 10 }) limit: number;
  @ApiProperty({ example: 1 }) pages: number;
}

export class ReportScheduleRecipientListResponseDTO extends PaginatedResponseDTO {
  @ApiProperty({ type: ReportScheduleRecipientPage }) declare response: ReportScheduleRecipientPage;
  @ApiProperty({ example: 'Record successfully found.' }) declare message: string;
}

export class ReportScheduleDTO {
  @ApiProperty({ example: faker.string.uuid() }) report_schedule_id: string;
  @ApiProperty({ example: `RPTSCH_${faker.string.numeric(10)}` }) report_schedule_code: string;
  @ApiProperty({ example: 'expense-claims' })
  report_type: string;
  @ApiProperty({ example: 'Expense Claim Report' }) report_title: string;
  @ApiProperty({ example: 'Expense Claim Report - Daily' }) name: string;
  @ApiProperty({ enum: ReportScheduleFrequency, example: 'DAILY' }) frequency: string;
  @ApiProperty({ example: '00:00' }) run_time: string;
  @ApiProperty({ example: 'Asia/Kolkata' }) time_zone: string;
  @ApiProperty({ example: null, nullable: true }) day_of_week: number | null;
  @ApiProperty({ type: [Number], example: null, nullable: true }) days_of_week: number[] | null;
  @ApiProperty({ example: null, nullable: true, description: '1-4, or 5 = Last.' })
  week_of_month: number | null;
  @ApiProperty({ example: null, nullable: true }) day_of_month: number | null;
  @ApiProperty({
    example: 'This report will be sent every day at 12:00 AM (Asia/Kolkata) starting December 17',
  })
  summary: string;
  @ApiProperty({ type: [ReportScheduleRecipientDTO] }) recipients: ReportScheduleRecipientDTO[];
  @ApiProperty({ type: [ReportScheduleRecipientDTO], example: [] })
  cc: ReportScheduleRecipientDTO[];
  @ApiProperty({ example: 'Email report scheduled' }) email_subject: string;
  @ApiProperty({ example: null, nullable: true }) email_note: string | null;
  @ApiProperty({ enum: ReportExportFormat, example: 'xlsx' }) format: string;
  @ApiProperty({ example: SCHEDULE_FILTERS_EXAMPLE }) filters: Record<string, unknown>;
  @ApiProperty({ type: [String], example: [] }) columns: string[];
  @ApiProperty({ example: null, nullable: true }) report_saved_view_id: string | null;
  @ApiProperty({ enum: ReportScheduleStatus, example: 'ACTIVE' }) status: string;
  @ApiProperty({ example: faker.date.soon().toISOString(), nullable: true })
  next_run_at: Date | null;
  @ApiProperty({ example: null, nullable: true }) last_run_at: Date | null;
  @ApiProperty({ example: null, nullable: true }) last_run_status: string | null;
  @ApiProperty({ example: faker.date.recent().toISOString() }) created_at: Date;
  @ApiProperty({ example: faker.date.recent().toISOString() }) updated_at: Date;
}

export class ReportScheduleResponseDTO extends SuccessResponseDTO {
  @ApiProperty({ type: ReportScheduleDTO }) declare response: ReportScheduleDTO;
  @ApiProperty({ example: 'Report scheduled successfully.' }) declare message: string;
}

export class ReportScheduleCreatedResponseDTO extends ReportScheduleResponseDTO {
  @ApiProperty({ example: 201 }) declare statusCode: number;
}

export class ReportSchedulePage {
  @ApiProperty({ type: [ReportScheduleDTO] }) list: ReportScheduleDTO[];
  @ApiProperty({ example: 1 }) total: number;
  @ApiProperty({ example: 1 }) page: number;
  @ApiProperty({ example: 10 }) limit: number;
  @ApiProperty({ example: 1 }) pages: number;
}

export class ReportScheduleListResponseDTO extends PaginatedResponseDTO {
  @ApiProperty({ type: ReportSchedulePage }) declare response: ReportSchedulePage;
  @ApiProperty({ example: 'Record successfully found.' }) declare message: string;
}

export class ReportScheduleDeletedResponseDTO extends SuccessResponseDTO {
  @ApiProperty({ example: { report_schedule_id: faker.string.uuid(), deleted: true } })
  declare response: { report_schedule_id: string; deleted: boolean };
  @ApiProperty({ example: 'Report schedule deleted successfully.' }) declare message: string;
}

export class ReportScheduleRunDTO {
  @ApiProperty({ example: faker.string.uuid() }) report_schedule_run_id: string;
  @ApiProperty({ enum: ReportScheduleRunStatus, example: 'SENT' }) status: string;
  @ApiProperty({ example: faker.date.recent().toISOString() }) scheduled_for: Date;
  @ApiProperty({ example: faker.date.recent().toISOString(), nullable: true })
  completed_at: Date | null;
  @ApiProperty({ example: 4, nullable: true }) row_count: number | null;
  @ApiProperty({ example: 1, nullable: true }) recipient_count: number | null;
  @ApiProperty({ example: null, nullable: true }) error_message: string | null;
}

/** "View Logs": the schedule timeline plus its delivery history. */
export class ReportScheduleLogsDTO {
  @ApiProperty({ example: faker.string.uuid() }) report_schedule_id: string;
  @ApiProperty({ example: 'Expense Claim Report - Daily' }) name: string;
  @ApiProperty({ example: faker.date.soon().toISOString(), nullable: true })
  next_trigger_at: Date | null;
  @ApiProperty({ example: faker.date.recent().toISOString() }) last_modified_at: Date;
  @ApiProperty({ example: 'Shin Chan', nullable: true }) last_modified_by: string | null;
  @ApiProperty({ example: faker.date.recent().toISOString() }) created_at: Date;
  @ApiProperty({ example: 'Shin Chan', nullable: true }) created_by: string | null;
  @ApiProperty({ type: [ReportScheduleRunDTO], description: 'Delivery history, newest first.' })
  list: ReportScheduleRunDTO[];
  @ApiProperty({ example: 3 }) total: number;
  @ApiProperty({ example: 1 }) page: number;
  @ApiProperty({ example: 10 }) limit: number;
  @ApiProperty({ example: 1 }) pages: number;
}

export class ReportScheduleLogsResponseDTO extends PaginatedResponseDTO {
  @ApiProperty({ type: ReportScheduleLogsDTO }) declare response: ReportScheduleLogsDTO;
  @ApiProperty({ example: 'Record successfully found.' }) declare message: string;
}

// ---------------------------------------------------------------------------
// Internal contracts
// ---------------------------------------------------------------------------

/** The fields that decide when a schedule fires. */
export interface ReportScheduleTiming {
  frequency: string;
  run_time: string;
  time_zone: string;
  day_of_week?: number | null;
  /** WEEKLY on several days; falls back to day_of_week. */
  days_of_week?: number[] | null;
  /** MONTHLY on the nth (5 = last) day_of_week instead of day_of_month. */
  week_of_month?: number | null;
  day_of_month?: number | null;
}
