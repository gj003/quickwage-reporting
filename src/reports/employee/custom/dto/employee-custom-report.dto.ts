import { faker } from '@faker-js/faker';
import { ApiProperty, ApiPropertyOptional, IntersectionType, PartialType } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  ArrayUnique,
  IsArray,
  IsEnum,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Length,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';
import {
  PaginatedResponseDTO,
  PaginationRequestDTO,
  SuccessResponseDTO,
} from 'src/common/classes/pagination.dto';
import { ReportExportFormat } from '../../../platform/dto/report-export-job.dto';
import type { EmployeeQueryContext } from '../../employee-query-base.js';
import type { FieldCatalogue } from '../employee-custom-report.catalogue.js';

/** File formats custom reports can be downloaded and emailed in. */
export const CUSTOM_REPORT_FORMATS = [ReportExportFormat.XLSX, ReportExportFormat.PDF];
export const MAX_COLUMNS = 60;
export const MAX_CONDITIONS = 20;
export const MAX_GROUPS = 2;
export const MAX_CONDITION_VALUES = 200;
export const MAX_VALUE_LENGTH = 255;
export const MAX_FORMULA_LENGTH = 500;
export const MAX_PAGE_SIZE = 500;
export const MAX_PAGE = 1_000_000;
/** PostgreSQL text can't hold NUL characters. */
export const NO_NUL = /^[^\0]*$/;

export enum CustomReportVisibility {
  PRIVATE = 'PRIVATE',
  COMPANY = 'COMPANY',
}

export enum CustomReportMatch {
  ALL = 'ALL',
  ANY = 'ANY',
}

export enum CustomReportFieldType {
  /** Free text. */
  TEXT = 'text',
  /** A short list of values; can be grouped by. */
  CHOICE = 'choice',
  /** YYYY-MM-DD. */
  DATE = 'date',
}

export enum CustomReportOperator {
  CONTAINS = 'contains',
  NOT_CONTAINS = 'not_contains',
  IS = 'is',
  IS_NOT = 'is_not',
  ANY_OF = 'any_of',
  NONE_OF = 'none_of',
  BETWEEN = 'between',
  ON_OR_AFTER = 'on_or_after',
  ON_OR_BEFORE = 'on_or_before',
  EMPTY = 'empty',
  NOT_EMPTY = 'not_empty',
}

// ---------------------------------------------------------------------------
// Internal contracts
// ---------------------------------------------------------------------------

/** Extra joins a field needs on top of EMPLOYEE_JOINS. */
export type CustomReportJoin =
  'manager' | 'l2_manager' | 'address' | 'onboarding' | 'exit' | 'pan' | 'aadhaar' | 'passport';

export interface CustomReportField {
  key: string;
  label: string;
  group: string;
  type: CustomReportFieldType;
  /** Fixed SQL returning text (dates as YYYY-MM-DD), or NULL when empty. */
  sql: string;
  /** Personal data, as marked in the employee master report. */
  sensitive?: boolean;
  /** ID numbers only: `sql` masks the number, this doesn't. */
  fullSql?: string;
  join?: CustomReportJoin;
}

export interface CustomReportDateRange {
  from: string;
  to: string;
}

export type CustomReportConditionValue = string | string[] | CustomReportDateRange;

export interface CustomReportCondition {
  field: string;
  operator: CustomReportOperator;
  value?: CustomReportConditionValue;
}

/** A parsed formula: a condition's position (from 1), or a group of them. */
export type CustomReportFormulaNode =
  number | { operator: 'AND' | 'OR'; items: CustomReportFormulaNode[] };

/** A definition whose fields, operators, values and formula have been checked. */
export interface CustomReportDefinition {
  columns: string[];
  conditions: CustomReportCondition[];
  match: CustomReportMatch;
  /** How conditions combine, e.g. "(1 AND 2) OR 3"; null to use `match`. */
  formula: string | null;
  group_by: string[];
}

export interface CustomReportQueryInput extends EmployeeQueryContext {
  fields: FieldCatalogue;
  definition: CustomReportDefinition;
  search?: string;
  employmentTypes?: string[];
  joinedFrom?: string;
  joinedTo?: string;
}

export interface PageRequest {
  page: number;
  limit: number;
}

export interface SqlQuery {
  sql: string;
  params: unknown[];
}

// ---------------------------------------------------------------------------
// Requests
// ---------------------------------------------------------------------------

const FIELD_KEY = /^[a-z0-9_]{1,60}$/;
const NUL_MESSAGE = { message: '$property has a character that is not allowed' };
const KEY_MESSAGE = 'must be a field key from GET /reports/employees/custom/fields';
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const COLUMNS_EXAMPLE = ['employee_id', 'full_name', 'department', 'date_of_joining'];
const CONDITIONS_EXAMPLE = [
  { field: 'department', operator: 'any_of', value: ['Sales', 'Finance'] },
  {
    field: 'date_of_joining',
    operator: 'between',
    value: { from: '2026-01-01', to: '2026-12-31' },
  },
  { field: 'personal_email', operator: 'empty' },
];

const FORMULA_EXAMPLE = '(1 AND 2) OR 3';

export class CustomReportConditionDTO {
  @ApiProperty({ example: 'department' })
  @Matches(FIELD_KEY, { message: `field ${KEY_MESSAGE}` })
  field: string;

  @ApiProperty({ enum: CustomReportOperator, example: CustomReportOperator.ANY_OF })
  @IsEnum(CustomReportOperator)
  operator: CustomReportOperator;

  @ApiPropertyOptional({
    description:
      'Text for contains/not_contains/is/is_not; a list for any_of/none_of; a date for ' +
      'on_or_after/on_or_before; { from, to } for between; nothing for empty/not_empty.',
    oneOf: [
      { type: 'string' },
      { type: 'array', items: { type: 'string' } },
      {
        type: 'object',
        properties: { from: { type: 'string' }, to: { type: 'string' } },
      },
    ],
    example: ['Sales', 'Finance'],
  })
  // Its shape depends on the field's type and the operator: checked by resolveDefinition().
  @IsOptional()
  value?: unknown;
}

/** What a report shows; shared by preview, create and update. */
export class CustomReportDefinitionDTO {
  @ApiProperty({
    type: [String],
    description: 'Field keys in display order.',
    example: COLUMNS_EXAMPLE,
  })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(MAX_COLUMNS)
  @ArrayUnique()
  @Matches(FIELD_KEY, { each: true, message: `each column ${KEY_MESSAGE}` })
  columns: string[];

  @ApiPropertyOptional({ type: [CustomReportConditionDTO], example: CONDITIONS_EXAMPLE })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(MAX_CONDITIONS)
  @ValidateNested({ each: true })
  @Type(() => CustomReportConditionDTO)
  conditions?: CustomReportConditionDTO[];

  @ApiPropertyOptional({
    enum: CustomReportMatch,
    default: CustomReportMatch.ALL,
    description: 'Whether an employee must meet all conditions or any one of them.',
  })
  @IsOptional()
  @IsEnum(CustomReportMatch)
  match?: CustomReportMatch;

  @ApiPropertyOptional({
    type: String,
    nullable: true,
    maxLength: MAX_FORMULA_LENGTH,
    description:
      'How conditions combine when all or any is not enough; match is then ignored. Numbers are ' +
      'positions in conditions, from 1, and each condition must be used. Only numbers, AND, OR ' +
      'and brackets; AND goes before OR. Null goes back to match.',
    example: FORMULA_EXAMPLE,
  })
  @IsOptional()
  @IsString()
  @MaxLength(MAX_FORMULA_LENGTH)
  formula?: string | null;

  @ApiPropertyOptional({
    type: [String],
    description: `Up to ${MAX_GROUPS} choice fields; rows come back ordered by them.`,
    example: ['department'],
  })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(MAX_GROUPS)
  @ArrayUnique()
  @Matches(FIELD_KEY, { each: true, message: `each group_by ${KEY_MESSAGE}` })
  group_by?: string[];
}

export class CreateEmployeeCustomReportDTO extends CustomReportDefinitionDTO {
  @ApiProperty({ example: 'Sales team contact list', maxLength: 80 })
  @IsString()
  @Length(1, 80)
  @Matches(/\S/, { message: 'name must not be blank' })
  @Matches(NO_NUL, NUL_MESSAGE)
  name: string;

  @ApiPropertyOptional({ example: 'Phone numbers for the weekly call.', maxLength: 500 })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  @Matches(NO_NUL, NUL_MESSAGE)
  description?: string;

  @ApiProperty({ example: 'Employee info', maxLength: 60 })
  @IsString()
  @Length(1, 60)
  @Matches(/\S/, { message: 'category must not be blank' })
  @Matches(NO_NUL, NUL_MESSAGE)
  category: string;

  @ApiPropertyOptional({
    enum: CustomReportVisibility,
    default: CustomReportVisibility.PRIVATE,
    description:
      'COMPANY lets everyone who can run employee reports open it. Each viewer still sees only ' +
      'the employees their own role covers.',
  })
  @IsOptional()
  @IsEnum(CustomReportVisibility)
  visibility?: CustomReportVisibility;
}

export class UpdateEmployeeCustomReportDTO extends PartialType(CreateEmployeeCustomReportDTO) {}

/** Repeats Min(1): IntersectionType drops rules inherited from PaginationRequestDTO. */
export class CustomReportPageRequestDTO extends PaginationRequestDTO {
  @ApiPropertyOptional({ default: 10, maximum: MAX_PAGE_SIZE, example: 50 })
  @IsInt()
  @Min(1)
  @Max(MAX_PAGE_SIZE)
  declare limit: number;

  @ApiPropertyOptional({ default: 1, maximum: MAX_PAGE, example: 1 })
  @IsInt()
  @Min(1)
  @Max(MAX_PAGE)
  declare page: number;

  @ApiPropertyOptional({ example: 'sales' })
  @IsOptional()
  @IsString()
  @Matches(NO_NUL, NUL_MESSAGE)
  declare search?: string;
}

export class PreviewEmployeeCustomReportDTO extends IntersectionType(
  CustomReportDefinitionDTO,
  CustomReportPageRequestDTO,
) {}

export class EmployeeCustomReportListRequestDTO extends CustomReportPageRequestDTO {
  @ApiPropertyOptional({ enum: CustomReportVisibility })
  @IsOptional()
  @IsEnum(CustomReportVisibility)
  visibility?: CustomReportVisibility;

  @ApiPropertyOptional({ example: 'Employee info' })
  @IsOptional()
  @IsString()
  @MaxLength(60)
  @Matches(NO_NUL, NUL_MESSAGE)
  category?: string;
}

export class CustomReportFieldValuesRequestDTO extends CustomReportPageRequestDTO {}

const IDS = 'Comma-separated ids from GET /reports/employees/filters, and/or unassigned.';

/** Filters applied on top of the saved conditions; also stored on views, schedules and exports. */
export class EmployeeCustomReportFiltersDTO {
  @ApiPropertyOptional({
    example: 'ACTIVE,PROBATION',
    description: 'Comma-separated statuses. Default: every status.',
  })
  @IsOptional()
  @IsString()
  status?: string;

  @ApiPropertyOptional({ example: '2,unassigned', description: IDS })
  @IsOptional()
  @IsString()
  department_id?: string;

  @ApiPropertyOptional({ example: '2,unassigned', description: IDS })
  @IsOptional()
  @IsString()
  business_unit_id?: string;

  @ApiPropertyOptional({ example: 'unassigned', description: IDS })
  @IsOptional()
  @IsString()
  legal_entity_id?: string;

  @ApiPropertyOptional({ example: '2,unassigned', description: IDS })
  @IsOptional()
  @IsString()
  location_id?: string;

  @ApiPropertyOptional({ example: 'PERMANENT,INTERN' })
  @IsOptional()
  @IsString()
  employment_type?: string;

  @ApiPropertyOptional({ example: '2026-01-01', description: 'Joined on or after this date.' })
  @IsOptional()
  @Matches(DATE, { message: 'joined_from must be in YYYY-MM-DD format' })
  joined_from?: string;

  @ApiPropertyOptional({ example: '2026-12-31', description: 'Joined on or before this date.' })
  @IsOptional()
  @Matches(DATE, { message: 'joined_to must be in YYYY-MM-DD format' })
  joined_to?: string;
}

export class RunEmployeeCustomReportDTO extends IntersectionType(
  EmployeeCustomReportFiltersDTO,
  CustomReportPageRequestDTO,
) {}

export class DownloadEmployeeCustomReportDTO extends EmployeeCustomReportFiltersDTO {
  @ApiProperty({ enum: CUSTOM_REPORT_FORMATS, example: ReportExportFormat.XLSX })
  @IsIn(CUSTOM_REPORT_FORMATS)
  format: ReportExportFormat;
}

// ---------------------------------------------------------------------------
// Responses
// ---------------------------------------------------------------------------

const PAGE_META = { total: 2, page: 1, limit: 10, pages: 1 };

export class PageDTO {
  @ApiProperty({ example: PAGE_META.total }) total: number;
  @ApiProperty({ example: PAGE_META.page }) page: number;
  @ApiProperty({ example: PAGE_META.limit }) limit: number;
  @ApiProperty({ example: PAGE_META.pages }) pages: number;
}

export class EmployeeCustomReportFieldDTO {
  @ApiProperty({ example: 'department' }) key: string;
  @ApiProperty({ example: 'Department' }) label: string;
  @ApiProperty({ example: 'Job' }) group: string;
  @ApiProperty({ enum: CustomReportFieldType, example: CustomReportFieldType.CHOICE })
  type: CustomReportFieldType;
  @ApiProperty({ example: true }) groupable: boolean;
  @ApiProperty({ example: false, description: 'Personal data.' }) sensitive: boolean;
  @ApiProperty({
    example: false,
    description: 'ID numbers: conditions can only check whether there is one.',
  })
  presence_only: boolean;
  @ApiProperty({
    example: true,
    description: 'False when no employee the viewer can see has a value.',
  })
  has_data: boolean;
}

export class EmployeeCustomReportFieldsResponseDTO extends SuccessResponseDTO {
  @ApiProperty({ type: [EmployeeCustomReportFieldDTO] })
  declare response: EmployeeCustomReportFieldDTO[];
}

export class CustomReportFieldValueDTO {
  @ApiProperty({ example: 'Sales' }) value: string;
  @ApiProperty({ example: 12, description: 'Employees with this value.' }) count: number;
}

export class CustomReportFieldValuesPage extends PageDTO {
  @ApiProperty({ type: [CustomReportFieldValueDTO] }) list: CustomReportFieldValueDTO[];
}

export class CustomReportFieldValuesResponseDTO extends PaginatedResponseDTO {
  @ApiProperty({ type: CustomReportFieldValuesPage })
  declare response: CustomReportFieldValuesPage;
}

export class EmployeeCustomReportDTO {
  @ApiProperty({ example: faker.string.uuid() }) employee_custom_report_id: string;
  @ApiProperty({ example: `EMPRPT_${faker.string.numeric(10)}` })
  employee_custom_report_code: string;
  @ApiProperty({ example: 'Sales team contact list' }) name: string;
  @ApiProperty({ example: 'Phone numbers for the weekly call.' }) description: string;
  @ApiProperty({ example: 'Employee info' }) category: string;
  @ApiProperty({ enum: CustomReportVisibility }) visibility: CustomReportVisibility;
  @ApiProperty({ type: [String], example: COLUMNS_EXAMPLE }) columns: string[];
  @ApiProperty({ type: [CustomReportConditionDTO], example: CONDITIONS_EXAMPLE })
  conditions: CustomReportCondition[];
  @ApiProperty({ enum: CustomReportMatch }) match: CustomReportMatch;
  @ApiProperty({ type: String, nullable: true, example: FORMULA_EXAMPLE }) formula: string | null;
  @ApiProperty({ type: [String], example: ['department'] }) group_by: string[];
  @ApiProperty({ example: true, description: 'Only the owner can change or delete a report.' })
  is_owner: boolean;
  @ApiProperty({ example: faker.date.recent().toISOString() }) created_at: Date;
  @ApiProperty({ example: faker.date.recent().toISOString() }) updated_at: Date;
}

export class EmployeeCustomReportResponseDTO extends SuccessResponseDTO {
  @ApiProperty({ type: EmployeeCustomReportDTO }) declare response: EmployeeCustomReportDTO;
}

export class EmployeeCustomReportCreatedResponseDTO extends EmployeeCustomReportResponseDTO {
  @ApiProperty({ example: 201 }) declare statusCode: number;
}

export class EmployeeCustomReportPage extends PageDTO {
  @ApiProperty({ type: [EmployeeCustomReportDTO] }) list: EmployeeCustomReportDTO[];
}

export class EmployeeCustomReportListResponseDTO extends PaginatedResponseDTO {
  @ApiProperty({ type: EmployeeCustomReportPage }) declare response: EmployeeCustomReportPage;
}

export class EmployeeCustomReportDeletedResponseDTO extends SuccessResponseDTO {
  @ApiProperty({ example: { employee_custom_report_id: faker.string.uuid(), deleted: true } })
  declare response: { employee_custom_report_id: string; deleted: boolean };
}

/** `user_id` plus one property per column and group_by field; null when empty. */
export type EmployeeCustomReportRowDTO = { user_id: string } & Record<string, string | null>;

export class EmployeeCustomReportRowsPage extends PageDTO {
  @ApiProperty({
    type: 'array',
    items: { type: 'object', additionalProperties: { type: 'string', nullable: true } },
    description: 'user_id plus one property per column and group_by field; dates are YYYY-MM-DD.',
    example: [
      {
        user_id: faker.string.uuid(),
        employee_id: 'EMP-12',
        full_name: faker.person.fullName(),
        department: 'Sales',
        date_of_joining: '2026-03-04',
      },
    ],
  })
  list: EmployeeCustomReportRowDTO[];
}

export class EmployeeCustomReportRowsResponseDTO extends PaginatedResponseDTO {
  @ApiProperty({ type: EmployeeCustomReportRowsPage })
  declare response: EmployeeCustomReportRowsPage;
}
