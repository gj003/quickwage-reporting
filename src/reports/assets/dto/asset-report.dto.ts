import { faker } from '@faker-js/faker';
import { ApiProperty, ApiPropertyOptional, IntersectionType } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
  IsEnum,
  IsObject,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  Validate,
  ValidateIf,
  ValidatorConstraint,
  type ValidationArguments,
  type ValidatorConstraintInterface,
} from 'class-validator';
import { MODULE_NAME, RolePermissionType } from 'src/common/enum';
import type { RequiredPermission } from 'src/auth/auth.decorators';
import {
  PaginatedResponseDTO,
  PaginationRequestDTO,
  SuccessResponseDTO,
} from 'src/common/classes/pagination.dto';

/** Module code stored on asset exports, views and schedules. */
export const REPORT_MODULE_ASSETS = 'ASSETS';

/** Permission for every asset report API (HRMS Assets > Asset Reports). */
export const ASSET_REPORT_PERMISSION: RequiredPermission = {
  module: MODULE_NAME.ASSETS,
  action: RolePermissionType.ASSET_REPORTS,
};

// ---------------------------------------------------------------------------
// Enum-like values
// ---------------------------------------------------------------------------

export enum AssetReportType {
  ALL_ASSETS = 'all-assets',
  ALL_ASSETS_IN_EACH_ASSET_TYPE = 'all-assets-in-each-asset-type',
  RECOVERED_ASSETS = 'recovered-assets',
}

/** "Asset Status" filter. NOT_AVAILABLE is HRMS `unavailable` (or an unavailable reason set). */
export enum AssetStatusFilter {
  AVAILABLE = 'AVAILABLE',
  NOT_AVAILABLE = 'NOT_AVAILABLE',
  ASSIGNED = 'ASSIGNED',
}

/** "Employment Status" of the employee an asset is assigned to. */
export enum AssetEmploymentStatus {
  WORKING = 'WORKING',
  RELIEVED = 'RELIEVED',
}

/** "Warranty Status": derived from Warranty Expires On (none = Not Applicable). */
export enum AssetWarrantyStatus {
  NOT_APPLICABLE = 'NOT_APPLICABLE',
  ACTIVE = 'ACTIVE',
  EXPIRED = 'EXPIRED',
}

/** "Warranty Expires On" presets, resolved when the report runs (today included). */
export enum AssetWarrantyExpiryPreset {
  NEXT_7_DAYS = 'NEXT_7_DAYS',
  NEXT_30_DAYS = 'NEXT_30_DAYS',
  NEXT_90_DAYS = 'NEXT_90_DAYS',
  CUSTOM = 'CUSTOM',
}

/**
 * "Asset Recovered On Date" presets, resolved when the report runs. As in
 * Keka, they cover the days before today: on 18 Dec, LAST_7_DAYS is 11-17 Dec.
 */
export enum AssetRecoveredPreset {
  LAST_7_DAYS = 'LAST_7_DAYS',
  LAST_14_DAYS = 'LAST_14_DAYS',
  LAST_30_DAYS = 'LAST_30_DAYS',
  CUSTOM = 'CUSTOM',
}

/** Filter names a report can accept (see the catalog's `filters`). */
export type AssetReportFilterKey =
  | 'category_ids'
  | 'type_ids'
  | 'asset_status'
  | 'location_ids'
  | 'employment_status'
  | 'warranty_status'
  | 'warranty_expires_on'
  | 'recovered_on'
  | 'search'
  | 'column_filters';

const csvOf = (values: string[]) => new RegExp(`^(${values.join('|')})(,(${values.join('|')}))*$`);
const UUID = '[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}';
const CSV_UUIDS = new RegExp(`^${UUID}(,${UUID})*$`);
const CSV_IDS = /^[A-Za-z0-9-]{1,64}(,[A-Za-z0-9-]{1,64})*$/;
const ISO_DATE = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;

/** Accepts an object, or its JSON text (query strings); anything else is left for @IsObject to reject. */
const parseJsonObject = ({ value }: { value: unknown }): unknown => {
  if (typeof value !== 'string') return value;
  try {
    return JSON.parse(value) as unknown;
  } catch {
    return value;
  }
};

/** An end date not before its start date; the start field's name is the constraint argument. */
@ValidatorConstraint({ name: 'notBeforeStart', async: false })
class NotBeforeStartConstraint implements ValidatorConstraintInterface {
  validate(end: unknown, args: ValidationArguments): boolean {
    const start = (args.object as Record<string, unknown>)[args.constraints[0] as string];
    return typeof start !== 'string' || typeof end !== 'string' || end >= start;
  }

  defaultMessage(args: ValidationArguments): string {
    return `${args.property} must be on or after ${args.constraints[0] as string}`;
  }
}

// ---------------------------------------------------------------------------
// Requests
// ---------------------------------------------------------------------------

/**
 * Filters shared by the asset reports. Each report accepts only the filters
 * listed in its catalog entry (GET /reports/assets); others are rejected.
 * Multi-select filters are comma-separated.
 */
export class AssetReportFiltersDTO {
  @ApiPropertyOptional({
    description:
      'Comma-separated asset category ids (UUID) from GET /reports/assets/filters. Required by All Assets and All Assets in Each Asset Type.',
    example: faker.string.uuid(),
  })
  @IsOptional()
  @Matches(CSV_UUIDS, { message: 'category_ids must be a comma-separated list of UUIDs' })
  category_ids?: string;

  @ApiPropertyOptional({
    description:
      'Comma-separated asset type ids (UUID) from GET /reports/assets/filters. Required by All Assets and All Assets in Each Asset Type.',
    example: faker.string.uuid(),
  })
  @IsOptional()
  @Matches(CSV_UUIDS, { message: 'type_ids must be a comma-separated list of UUIDs' })
  type_ids?: string;

  @ApiPropertyOptional({
    description: `Comma-separated asset statuses: ${Object.values(AssetStatusFilter).join(', ')}.`,
    example: `${AssetStatusFilter.AVAILABLE},${AssetStatusFilter.ASSIGNED}`,
  })
  @IsOptional()
  @Matches(csvOf(Object.values(AssetStatusFilter)), {
    message: `asset_status must be a comma-separated list of: ${Object.values(AssetStatusFilter).join(', ')}`,
  })
  asset_status?: string;

  @ApiPropertyOptional({
    description: 'Comma-separated asset location ids from GET /reports/assets/filters.',
    example: '12,15',
  })
  @IsOptional()
  @Matches(CSV_IDS, { message: 'location_ids must be a comma-separated list of ids' })
  location_ids?: string;

  @ApiPropertyOptional({
    description: `Comma-separated employment statuses of the assignee: ${Object.values(AssetEmploymentStatus).join(', ')}. Unassigned assets never match.`,
    example: AssetEmploymentStatus.WORKING,
  })
  @IsOptional()
  @Matches(csvOf(Object.values(AssetEmploymentStatus)), {
    message: `employment_status must be a comma-separated list of: ${Object.values(AssetEmploymentStatus).join(', ')}`,
  })
  employment_status?: string;

  @ApiPropertyOptional({
    description: `Comma-separated warranty statuses: ${Object.values(AssetWarrantyStatus).join(', ')}.`,
    example: AssetWarrantyStatus.ACTIVE,
  })
  @IsOptional()
  @Matches(csvOf(Object.values(AssetWarrantyStatus)), {
    message: `warranty_status must be a comma-separated list of: ${Object.values(AssetWarrantyStatus).join(', ')}`,
  })
  warranty_status?: string;

  @ApiPropertyOptional({
    enum: AssetWarrantyExpiryPreset,
    description:
      'Warranty Expires On preset, resolved when the report runs (saved views and schedules roll forward). Use CUSTOM (or omit) with warranty_from/warranty_to.',
    example: AssetWarrantyExpiryPreset.NEXT_30_DAYS,
  })
  @IsOptional()
  @IsEnum(AssetWarrantyExpiryPreset)
  warranty_preset?: AssetWarrantyExpiryPreset;

  @ApiPropertyOptional({
    description: 'Warranty expires on or after (YYYY-MM-DD).',
    example: '2026-12-18',
  })
  @IsOptional()
  @Matches(ISO_DATE, { message: 'warranty_from must be a valid date in YYYY-MM-DD format' })
  warranty_from?: string;

  @ApiPropertyOptional({
    description: 'Warranty expires on or before (YYYY-MM-DD).',
    example: '2027-03-31',
  })
  @IsOptional()
  @Matches(ISO_DATE, { message: 'warranty_to must be a valid date in YYYY-MM-DD format' })
  @ValidateIf((o: AssetReportFiltersDTO) => !!o.warranty_from && !!o.warranty_to)
  @Validate(NotBeforeStartConstraint, ['warranty_from'])
  warranty_to?: string;

  @ApiPropertyOptional({
    enum: AssetRecoveredPreset,
    description:
      'Asset Recovered On Date preset (Recovered Assets; this or recovered_from/recovered_to is required). Resolved when the report runs.',
    example: AssetRecoveredPreset.LAST_7_DAYS,
  })
  @IsOptional()
  @IsEnum(AssetRecoveredPreset)
  recovered_preset?: AssetRecoveredPreset;

  @ApiPropertyOptional({
    description: 'Recovered on or after (YYYY-MM-DD).',
    example: '2026-12-16',
  })
  @IsOptional()
  @Matches(ISO_DATE, { message: 'recovered_from must be a valid date in YYYY-MM-DD format' })
  recovered_from?: string;

  @ApiPropertyOptional({
    description: 'Recovered on or before (YYYY-MM-DD).',
    example: '2026-12-18',
  })
  @IsOptional()
  @Matches(ISO_DATE, { message: 'recovered_to must be a valid date in YYYY-MM-DD format' })
  @ValidateIf((o: AssetReportFiltersDTO) => !!o.recovered_from && !!o.recovered_to)
  @Validate(NotBeforeStartConstraint, ['recovered_from'])
  recovered_to?: string;

  @ApiPropertyOptional({
    description:
      'The Search box: case-insensitive partial match on asset id, name, description and the assignee (number/name).',
    example: 'Monitor',
  })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  search?: string;

  @ApiPropertyOptional({
    description:
      'Show Column Filters: column key -> text, each a case-insensitive "contains" on that column as displayed. ' +
      'An object in request bodies; JSON text in query strings, e.g. {"asset_id":"26-001"}.',
    example: '{"asset_id":"26-001"}',
    type: String,
  })
  @IsOptional()
  @Transform(parseJsonObject)
  @IsObject({
    message: 'column_filters must be an object (or its JSON text) of column key -> text',
  })
  column_filters?: Record<string, string>;
}

/** Run a report: filters plus pagination (page, limit max 500) and column choice. */
export class AssetReportRequestDTO extends IntersectionType(
  PaginationRequestDTO,
  AssetReportFiltersDTO,
) {
  @ApiPropertyOptional({
    description:
      'Comma-separated column keys to return, in display order (GET /reports/assets/{type}/columns; custom fields from GET /reports/assets/filters). Default: all.',
    example: 'asset_id,asset_name,asset_category,asset_type,asset_status',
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
const NA = 'Not Available';

class AssetBaseRowDTO {
  @ApiProperty({ example: 'TEST-MON-26-001' }) asset_id: string;
  @ApiProperty({ example: 'TEST Monitor 22 inch' }) asset_name: string;
  @ApiProperty({ example: '' }) asset_description: string;
  @ApiProperty({ example: 'TEST - Demo Equipment' }) asset_category: string;
  @ApiProperty({ example: 'TEST - Monitor' }) asset_type: string;
  @ApiProperty({ example: 'Bahrain' }) asset_location: string;
}

class AssetInventoryRowDTO extends AssetBaseRowDTO {
  @ApiProperty({ example: null, nullable: true }) purchased_on: string | null;
  @ApiProperty({ example: 'Not Applicable' }) warranty_expiry_status: string;
  @ApiProperty({ example: null, nullable: true }) warranty_expires_on: string | null;
  @ApiProperty({ example: 'Fair' }) asset_condition: string;
  @ApiProperty({ example: 'Available' }) asset_status: string;
  @ApiProperty({ example: '' }) reason_if_not_available: string;
  @ApiProperty({ example: 'Not Applicable' }) acknowledgement_status: string;
  @ApiProperty({ example: '' }) assigned_to_employee_number: string;
  @ApiProperty({ example: '' }) employee_name_if_assigned: string;
  @ApiProperty({ example: NA }) employee_department_if_assigned: string;
  @ApiProperty({ example: NA, description: 'HRMS has no sub-departments yet.' })
  employee_sub_department_if_assigned: string;
  @ApiProperty({ example: null, nullable: true }) date_of_asset_assignment: string | null;
}

export class AllAssetsRowDTO extends AssetInventoryRowDTO {
  @ApiProperty({ example: '', description: 'Working or Relieved; empty when unassigned.' })
  employment_status: string;
}

export class AssetsByTypeRowDTO extends AssetInventoryRowDTO {
  @ApiPropertyOptional({
    example: '27 inch',
    description:
      'Custom fields of the selected asset types appear as extra keys `cf_<name>` (see GET /reports/assets/filters, types[].custom_fields).',
  })
  cf_screen_size?: string;
}

export class RecoveredAssetRowDTO extends AssetBaseRowDTO {
  @ApiProperty({ example: 'Shin Chan' }) assigned_to: string;
  @ApiProperty({
    example: faker.string.uuid(),
    nullable: true,
    description: 'Links Assigned To to the profile.',
  })
  assigned_to_user_id: string | null;
  @ApiProperty({ example: 'HR' }) assigned_employee_department: string;
  @ApiProperty({ example: NA }) assigned_employee_sub_department: string;
  @ApiProperty({ example: isoDate(), nullable: true }) assigned_on: string | null;
  @ApiProperty({
    example: NA,
    description: 'HRMS does not record the condition at assignment yet.',
  })
  condition_during_assignment: string;
  @ApiProperty({ example: 'Shin Chan' }) recovered_by: string;
  @ApiProperty({ example: faker.string.uuid(), nullable: true }) recovered_by_user_id:
    string | null;
  @ApiProperty({ example: isoDate(), nullable: true }) recovered_on: string | null;
  @ApiProperty({ example: 'Fair' }) condition_during_recovery: string;
  @ApiProperty({ example: 'Collect from payroll' }) asset_damage_recovery_mode: string;
  @ApiProperty({ example: 1500, nullable: true }) asset_damage_charge: number | null;
  @ApiProperty({ example: 'Display panel cracked' }) asset_damage_comment: string;
  @ApiProperty({ example: NA, description: 'HRMS does not track damage recovery status yet.' })
  damage_recovery_status: string;
}

// ---------------------------------------------------------------------------
// Paginated responses
// ---------------------------------------------------------------------------

class AssetReportPageBase {
  @ApiProperty({ example: 3 }) total: number;
  @ApiProperty({ example: 1 }) page: number;
  @ApiProperty({ example: 10 }) limit: number;
  @ApiProperty({ example: 1 }) pages: number;
}

/** Generic page returned by the report service; narrowed per endpoint in Swagger. */
export interface AssetReportPage {
  list: Record<string, string | number | null>[];
  total: number;
  page: number;
  limit: number;
  pages: number;
}

const FOUND = 'Record successfully found.';

export class AllAssetsPage extends AssetReportPageBase {
  @ApiProperty({ type: [AllAssetsRowDTO] }) list: AllAssetsRowDTO[];
}
export class AssetsByTypePage extends AssetReportPageBase {
  @ApiProperty({ type: [AssetsByTypeRowDTO] }) list: AssetsByTypeRowDTO[];
}
export class RecoveredAssetsPage extends AssetReportPageBase {
  @ApiProperty({ type: [RecoveredAssetRowDTO] }) list: RecoveredAssetRowDTO[];
}

export class AllAssetsResponseDTO extends PaginatedResponseDTO {
  @ApiProperty({ type: AllAssetsPage }) declare response: AllAssetsPage;
  @ApiProperty({ example: FOUND }) declare message: string;
}
export class AssetsByTypeResponseDTO extends PaginatedResponseDTO {
  @ApiProperty({ type: AssetsByTypePage }) declare response: AssetsByTypePage;
  @ApiProperty({ example: FOUND }) declare message: string;
}
export class RecoveredAssetsResponseDTO extends PaginatedResponseDTO {
  @ApiProperty({ type: RecoveredAssetsPage }) declare response: RecoveredAssetsPage;
  @ApiProperty({ example: FOUND }) declare message: string;
}

// ---------------------------------------------------------------------------
// Catalog and filter options
// ---------------------------------------------------------------------------

export class AssetReportCatalogRequestDTO extends PaginationRequestDTO {}

export class AssetReportCatalogItemDTO {
  @ApiProperty({ enum: AssetReportType, example: AssetReportType.ALL_ASSETS })
  type: AssetReportType;
  @ApiProperty({ example: 'All Assets' }) title: string;
  @ApiProperty({ example: 'List of all assets grouped by category & asset type.' })
  description: string;
  @ApiProperty({
    type: [String],
    example: ['category_ids', 'type_ids', 'asset_status', 'location_ids', 'employment_status'],
  })
  filters: string[];
  @ApiProperty({
    type: [String],
    example: ['category_ids', 'type_ids'],
    description:
      'Filters that must be set before the report runs ("Please select … and click run").',
  })
  required_filters: string[];
  @ApiProperty({ type: [String], example: ['Asset Id', 'Asset Name'] }) columns: string[];
  @ApiProperty({ type: [String], example: ['xlsx'], description: 'Download formats offered.' })
  formats: string[];
  @ApiProperty({ example: true, description: 'Whether the report can be scheduled by email.' })
  schedulable: boolean;
  @ApiProperty({
    example: false,
    description: 'True when custom fields of the selected types become columns.',
  })
  custom_field_columns: boolean;
}

export class AssetReportCatalogPage extends AssetReportPageBase {
  @ApiProperty({ type: [AssetReportCatalogItemDTO] }) list: AssetReportCatalogItemDTO[];
}

export class AssetReportCatalogResponseDTO extends PaginatedResponseDTO {
  @ApiProperty({ type: AssetReportCatalogPage }) declare response: AssetReportCatalogPage;
  @ApiProperty({ example: FOUND }) declare message: string;
}

export class AssetFilterOptionDTO {
  @ApiProperty({ example: faker.string.uuid() }) id: string;
  @ApiProperty({ example: 'TEST - Demo Equipment' }) label: string;
}

export class AssetCustomFieldColumnDTO {
  @ApiProperty({
    example: 'cf_screen_size',
    description: 'Column key in rows, views and schedules.',
  })
  key: string;
  @ApiProperty({ example: 'Screen Size' }) label: string;
}

export class AssetTypeFilterOptionDTO extends AssetFilterOptionDTO {
  @ApiProperty({
    example: faker.string.uuid(),
    description: 'Asset Type is filtered by the selected categories.',
  })
  category_id: string;
  @ApiProperty({
    type: [AssetCustomFieldColumnDTO],
    description: 'Extra columns in All Assets in Each Asset Type.',
  })
  custom_fields: AssetCustomFieldColumnDTO[];
}

export class AssetReportFilterOptionsDTO {
  @ApiProperty({ type: [AssetFilterOptionDTO] }) categories: AssetFilterOptionDTO[];
  @ApiProperty({ type: [AssetTypeFilterOptionDTO] }) types: AssetTypeFilterOptionDTO[];
  @ApiProperty({
    type: [AssetFilterOptionDTO],
    example: [{ id: AssetStatusFilter.AVAILABLE, label: 'Available' }],
  })
  assetStatuses: AssetFilterOptionDTO[];
  @ApiProperty({ type: [AssetFilterOptionDTO], example: [{ id: '12', label: 'Bahrain' }] })
  locations: AssetFilterOptionDTO[];
  @ApiProperty({
    type: [AssetFilterOptionDTO],
    example: [{ id: AssetEmploymentStatus.WORKING, label: 'Working' }],
  })
  employmentStatuses: AssetFilterOptionDTO[];
  @ApiProperty({
    type: [AssetFilterOptionDTO],
    example: [{ id: AssetWarrantyStatus.ACTIVE, label: 'Active' }],
  })
  warrantyStatuses: AssetFilterOptionDTO[];
  @ApiProperty({
    type: [AssetFilterOptionDTO],
    example: [{ id: AssetWarrantyExpiryPreset.NEXT_7_DAYS, label: 'Next 7 days' }],
  })
  warrantyExpiryPresets: AssetFilterOptionDTO[];
  @ApiProperty({
    type: [AssetFilterOptionDTO],
    example: [{ id: AssetRecoveredPreset.LAST_7_DAYS, label: 'Last 7 days' }],
  })
  recoveredPresets: AssetFilterOptionDTO[];
}

export class AssetReportFilterOptionsResponseDTO extends SuccessResponseDTO {
  @ApiProperty({ type: AssetReportFilterOptionsDTO }) declare response: AssetReportFilterOptionsDTO;
  @ApiProperty({ example: FOUND }) declare message: string;
}
