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

/** Module code stored on payroll exports, views and schedules. */
export const REPORT_MODULE_PAYROLL = 'PAYROLL';

/** Permission for every payroll report API (HRMS Payroll > Payroll Reports). */
export const PAYROLL_REPORT_PERMISSION: RequiredPermission = {
  module: MODULE_NAME.PAYROLL,
  action: RolePermissionType.PAYROLL_REPORTS,
};

// ---------------------------------------------------------------------------
// Enum-like values
// ---------------------------------------------------------------------------

/** Payroll > Reports > Payroll Reports, in Keka's order. */
export enum PayrollReportType {
  AIR_TICKET_BOOKING_HISTORY = 'air-ticket-booking-history',
  AIR_TICKET_REQUEST_REPORT = 'air-ticket-request-report',
  BONUS_REVISION_REPORT = 'bonus-revision-report',
  BONUS_STATUS_REPORT = 'bonus-status-report',
  CURRENT_CTC = 'current-ctc',
  CURRENT_REGULAR_SALARY = 'current-regular-salary',
  CURRENT_SALARY_STRUCTURE = 'current-salary-structure',
  CURRENT_SALARY_STRUCTURE_WITH_BONUS = 'current-salary-structure-with-bonus',
  EMPLOYEE_CTC_REPORT = 'employee-ctc-report',
  FINANCIAL_INFORMATION = 'financial-information',
  LEAVE_ADVANCE_LIABILITY_REPORT = 'leave-advance-liability-report',
  PAYGROUP_CONFIGURATION_BASED_CTC = 'paygroup-configuration-based-ctc',
  PERKS_INFORMATION = 'perks-information',
  SALARY_REVISION_REPORT = 'salary-revision-report',
  EMPLOYEE_BANK_DETAILS_REPORT = 'employee-bank-details-report',
}

/** "Remuneration Type" (HRMS stores Annual, Monthly, Daily, Hourly, Piece/Units). */
export enum PayrollRemunerationType {
  ANNUAL = 'ANNUAL',
  MONTHLY = 'MONTHLY',
  DAILY = 'DAILY',
  HOURLY = 'HOURLY',
  PIECE_UNITS = 'PIECE_UNITS',
}

/** "Frequency" of Current Salary Structure: amounts per year or per month. */
export enum PayrollAmountFrequency {
  ANNUALLY = 'ANNUALLY',
  MONTHLY = 'MONTHLY',
}

/** "Employment Status". Relieved = deactivated, INACTIVE or exited. */
export enum PayrollEmploymentStatus {
  WORKING = 'WORKING',
  RELIEVED = 'RELIEVED',
}

/**
 * "Date Range" / "Requested On Date" presets, resolved when the report runs.
 * As in Keka they cover the days before today: on 21 Dec, LAST_30_DAYS is
 * 21 Nov-20 Dec.
 */
export enum PayrollDatePreset {
  LAST_7_DAYS = 'LAST_7_DAYS',
  LAST_14_DAYS = 'LAST_14_DAYS',
  LAST_30_DAYS = 'LAST_30_DAYS',
  CUSTOM = 'CUSTOM',
}

/** Filter names a report can accept (see the catalog's `filters`). */
export type PayrollReportFilterKey =
  | 'country'
  | 'currency'
  | 'pay_group_ids'
  | 'date_range'
  | 'financial_year'
  | 'remuneration_type'
  | 'frequency'
  | 'employment_status'
  | 'job_title_ids'
  | 'cost_center_ids'
  | 'business_unit_ids'
  | 'department_ids'
  | 'location_ids'
  | 'search'
  | 'column_filters';

const csvOf = (values: string[]) => new RegExp(`^(${values.join('|')})(,(${values.join('|')}))*$`);
const UUID = '[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}';
const CSV_UUIDS = new RegExp(`^${UUID}(,${UUID})*$`);
const CSV_IDS = /^[A-Za-z0-9_-]{1,64}(,[A-Za-z0-9_-]{1,64})*$/;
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
@ValidatorConstraint({ name: 'payrollNotBeforeStart', async: false })
class NotBeforeStartConstraint implements ValidatorConstraintInterface {
  validate(end: unknown, args: ValidationArguments): boolean {
    const start = (args.object as Record<string, unknown>)[args.constraints[0] as string];
    return typeof start !== 'string' || typeof end !== 'string' || end >= start;
  }

  defaultMessage(args: ValidationArguments): string {
    return `${args.property} must be on or after ${args.constraints[0] as string}`;
  }
}

/** "2027-2028": consecutive years. */
@ValidatorConstraint({ name: 'financialYear', async: false })
class FinancialYearConstraint implements ValidatorConstraintInterface {
  validate(value: unknown): boolean {
    const match = typeof value === 'string' ? /^(\d{4})-(\d{4})$/.exec(value) : null;
    return !!match && Number(match[2]) === Number(match[1]) + 1;
  }

  defaultMessage(): string {
    return 'financial_year must be YYYY-YYYY with consecutive years, e.g. 2027-2028 (APR 2027 - MAR 2028)';
  }
}

// ---------------------------------------------------------------------------
// Requests
// ---------------------------------------------------------------------------

/**
 * Filters shared by the payroll reports. Each report accepts only the filters
 * listed in its catalog entry (GET /reports/payroll); others are rejected.
 * Multi-select filters are comma-separated; ids come from GET /reports/payroll/filters.
 */
export class PayrollReportFiltersDTO {
  @ApiPropertyOptional({
    description: 'Country of the pay group (ISO code from GET /reports/payroll/filters), e.g. IN.',
    example: 'IN',
  })
  @IsOptional()
  @Matches(/^[A-Za-z]{2,3}$/, { message: 'country must be a 2 or 3 letter country code' })
  country?: string;

  @ApiPropertyOptional({
    description: 'Currency of the pay group (ISO code), e.g. INR for India Rupee.',
    example: 'INR',
  })
  @IsOptional()
  @Matches(/^[A-Za-z]{3}$/, { message: 'currency must be a 3 letter currency code' })
  currency?: string;

  @ApiPropertyOptional({
    description:
      'Comma-separated pay group ids (UUID). Required by Bonus Status, Current Salary Structure, Employee CTC, Perks Information and Salary Revision.',
    example: faker.string.uuid(),
  })
  @IsOptional()
  @Matches(CSV_UUIDS, { message: 'pay_group_ids must be a comma-separated list of UUIDs' })
  pay_group_ids?: string;

  @ApiPropertyOptional({
    enum: PayrollDatePreset,
    description:
      'Date Range preset, resolved when the report runs (saved views and schedules roll forward). Use CUSTOM (or omit) with from_date/to_date.',
    example: PayrollDatePreset.LAST_30_DAYS,
  })
  @IsOptional()
  @IsEnum(PayrollDatePreset)
  date_preset?: PayrollDatePreset;

  @ApiPropertyOptional({ description: 'Date Range start (YYYY-MM-DD).', example: '2027-07-01' })
  @IsOptional()
  @Matches(ISO_DATE, { message: 'from_date must be a valid date in YYYY-MM-DD format' })
  from_date?: string;

  @ApiPropertyOptional({ description: 'Date Range end (YYYY-MM-DD).', example: '2027-07-31' })
  @IsOptional()
  @Matches(ISO_DATE, { message: 'to_date must be a valid date in YYYY-MM-DD format' })
  @ValidateIf((o: PayrollReportFiltersDTO) => !!o.from_date && !!o.to_date)
  @Validate(NotBeforeStartConstraint, ['from_date'])
  to_date?: string;

  @ApiPropertyOptional({
    description: 'Financial Year (April to March): "2027-2028" is APR 2027 - MAR 2028.',
    example: '2027-2028',
  })
  @IsOptional()
  @Validate(FinancialYearConstraint)
  financial_year?: string;

  @ApiPropertyOptional({
    description: `Comma-separated remuneration types: ${Object.values(PayrollRemunerationType).join(', ')}.`,
    example: PayrollRemunerationType.ANNUAL,
  })
  @IsOptional()
  @Matches(csvOf(Object.values(PayrollRemunerationType)), {
    message: `remuneration_type must be a comma-separated list of: ${Object.values(PayrollRemunerationType).join(', ')}`,
  })
  remuneration_type?: string;

  @ApiPropertyOptional({
    enum: PayrollAmountFrequency,
    description:
      'Current Salary Structure: show amounts per year (ANNUALLY) or per month (MONTHLY).',
    example: PayrollAmountFrequency.ANNUALLY,
  })
  @IsOptional()
  @IsEnum(PayrollAmountFrequency)
  frequency?: PayrollAmountFrequency;

  @ApiPropertyOptional({
    description: `Comma-separated employment statuses: ${Object.values(PayrollEmploymentStatus).join(', ')}.`,
    example: PayrollEmploymentStatus.WORKING,
  })
  @IsOptional()
  @Matches(csvOf(Object.values(PayrollEmploymentStatus)), {
    message: `employment_status must be a comma-separated list of: ${Object.values(PayrollEmploymentStatus).join(', ')}`,
  })
  employment_status?: string;

  @ApiPropertyOptional({
    description: 'Comma-separated job title (designation) ids.',
    example: '3,7',
  })
  @IsOptional()
  @Matches(CSV_IDS, { message: 'job_title_ids must be a comma-separated list of ids' })
  job_title_ids?: string;

  @ApiPropertyOptional({ description: 'Comma-separated cost center ids.', example: '1,4' })
  @IsOptional()
  @Matches(CSV_IDS, { message: 'cost_center_ids must be a comma-separated list of ids' })
  cost_center_ids?: string;

  @ApiPropertyOptional({ description: 'Comma-separated business unit ids.', example: '1,2' })
  @IsOptional()
  @Matches(CSV_IDS, { message: 'business_unit_ids must be a comma-separated list of ids' })
  business_unit_ids?: string;

  @ApiPropertyOptional({ description: 'Comma-separated department ids.', example: '5' })
  @IsOptional()
  @Matches(CSV_IDS, { message: 'department_ids must be a comma-separated list of ids' })
  department_ids?: string;

  @ApiPropertyOptional({ description: 'Comma-separated work location ids.', example: '12' })
  @IsOptional()
  @Matches(CSV_IDS, { message: 'location_ids must be a comma-separated list of ids' })
  location_ids?: string;

  @ApiPropertyOptional({
    description: 'The Search box: case-insensitive partial match on employee number and name.',
    example: 'Kishore',
  })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  search?: string;

  @ApiPropertyOptional({
    description:
      'Show Column Filters: column key -> text, each a case-insensitive "contains" on that column as displayed. ' +
      'An object in request bodies; JSON text in query strings, e.g. {"department":"HR"}. Standard columns only.',
    example: '{"department":"HR"}',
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
export class PayrollReportRequestDTO extends IntersectionType(
  PaginationRequestDTO,
  PayrollReportFiltersDTO,
) {
  @ApiPropertyOptional({
    description:
      'Comma-separated column keys to return, in display order (GET /reports/payroll/{type}/columns, which includes salary component `comp_*` and bonus type `bonus_*` columns). Default: the default visible columns.',
    example: 'employee_number,employee_name,pay_group,total_ctc,comp_basic',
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

const NA = 'Not Available';
const isoDate = () => faker.date.recent({ days: 60 }).toISOString().slice(0, 10);
const money = () => faker.number.int({ min: 10000, max: 900000 });

class PayrollEmployeeRowDTO {
  @ApiProperty({ example: '87881' }) employee_number: string;
  @ApiProperty({ example: 'Kishore Kumar' }) employee_name: string;
  @ApiProperty({
    example: faker.string.uuid(),
    nullable: true,
    description: 'Links Employee Name to the profile (JSON only).',
  })
  employee_user_id: string | null;
}

/** Job and org columns shown on most payroll reports. */
class PayrollOrgRowDTO extends PayrollEmployeeRowDTO {
  @ApiProperty({ example: 'Reports Group' }) pay_group: string;
  @ApiProperty({ example: 'Working' }) employment_status: string;
  @ApiProperty({ example: 'Permanent' }) worker_type: string;
  @ApiProperty({ example: 'Payroll Specialist' }) job_title: string;
  @ApiProperty({ example: 'Finance' }) department: string;
  @ApiProperty({ example: NA, description: 'HRMS has no sub-departments yet.' })
  sub_department: string;
  @ApiProperty({ example: 'TechNova Solutions' }) location: string;
  @ApiProperty({ example: 'First unit' }) business_unit: string;
  @ApiProperty({ example: 'COST CENTRE ONE' }) cost_center: string;
}

class PayrollSalaryBaseRowDTO extends PayrollOrgRowDTO {
  @ApiProperty({ example: '2026-01-01', nullable: true }) date_of_joining: string | null;
  @ApiProperty({ example: 'Annual' }) remuneration_type: string;
  @ApiProperty({ example: '2026-01-01', nullable: true }) revision_effective_from: string | null;
  @ApiProperty({ example: isoDate(), nullable: true }) last_updated_on: string | null;
}

const COMPONENT_NOTE =
  'Salary components of the company appear as extra keys `comp_<code>` (e.g. comp_basic, comp_hra, comp_pf_employee), listed by GET /reports/payroll/{type}/columns.';
const BONUS_NOTE =
  'Bonus types of the company appear as extra keys `bonus_<type>` (e.g. bonus_performance_bonus).';

export class BonusStatusRowDTO extends PayrollOrgRowDTO {
  @ApiProperty({ example: 'Regular' }) payroll_type: string;
  @ApiProperty({ example: 'Performance Bonus' }) bonus_type: string;
  @ApiProperty({ example: money(), nullable: true }) payable_amount: number | null;
  @ApiProperty({ example: '2027-07-15', nullable: true }) payout_date: string | null;
  @ApiProperty({ example: 'Q1 performance' }) note: string;
  @ApiProperty({ example: money(), nullable: true }) paid_amount: number | null;
  @ApiProperty({ example: '2027-07-31', nullable: true }) paid_date: string | null;
  @ApiProperty({ example: 'Paid' }) status: string;
  @ApiProperty({ example: NA, description: 'HRMS records no bonus remarks yet.' })
  remarks: string;
}

export class CurrentCtcRowDTO extends PayrollSalaryBaseRowDTO {
  @ApiProperty({ example: 1200000, nullable: true }) total_ctc: number | null;
  @ApiProperty({ example: 100000, nullable: true, description: BONUS_NOTE }) total_bonus:
    number | null;
  @ApiProperty({ example: 50000, nullable: true }) total_perk: number | null;
  @ApiProperty({ example: 1050000, nullable: true }) regular_salary: number | null;
  @ApiProperty({ example: 1000000, nullable: true, description: COMPONENT_NOTE }) total:
    number | null;
  @ApiPropertyOptional({ example: 500000 }) comp_basic?: number;
  @ApiPropertyOptional({ example: 50000 }) bonus_performance_bonus?: number;
}

export class CurrentRegularSalaryRowDTO extends PayrollSalaryBaseRowDTO {
  @ApiProperty({ example: 'Standard Structure' }) structure_name: string;
  @ApiProperty({ example: 1050000, nullable: true }) salary: number | null;
}

export class CurrentSalaryStructureRowDTO extends PayrollSalaryBaseRowDTO {
  @ApiProperty({ example: 'Annually', description: 'Hidden by default, as in Keka.' })
  frequency: string;
  @ApiProperty({
    example: 1050000,
    nullable: true,
    description: 'Regular salary in the chosen frequency.',
  })
  annual: number | null;
  @ApiProperty({ example: 1000000, nullable: true, description: COMPONENT_NOTE }) total:
    number | null;
  @ApiProperty({ example: 950000, nullable: true, description: 'Earnings less deductions.' })
  net_pay: number | null;
  @ApiPropertyOptional({ example: 500000 }) comp_basic?: number;
}

export class CurrentSalaryWithBonusRowDTO extends PayrollSalaryBaseRowDTO {
  @ApiProperty({ example: 1150000, nullable: true }) current_salary_bonus: number | null;
  @ApiProperty({ example: 100000, nullable: true, description: BONUS_NOTE }) total_bonus:
    number | null;
  @ApiProperty({ example: 1050000, nullable: true }) current_salary: number | null;
  @ApiProperty({ example: 1000000, nullable: true, description: COMPONENT_NOTE }) total:
    number | null;
  @ApiPropertyOptional({ example: 500000 }) comp_basic?: number;
  @ApiPropertyOptional({ example: 50000 }) bonus_performance_bonus?: number;
}

export class EmployeeCtcRowDTO extends PayrollOrgRowDTO {
  @ApiProperty({ example: '2026-01-01', nullable: true }) date_of_joining: string | null;
  @ApiProperty({ example: 'Annual' }) remuneration_type: string;
  @ApiProperty({ example: '2026-12-01', nullable: true }) ctc_effective_from_date: string | null;
  @ApiProperty({ example: 2, description: 'Revision number of the employee (1 = first).' })
  version: number | null;
  @ApiProperty({ example: 1200000, nullable: true }) ctc: number | null;
  @ApiProperty({ example: 100000, nullable: true }) total_bonus: number | null;
  @ApiProperty({
    example: 25000,
    nullable: true,
    description: `Components the pay group pays outside the salary structure. ${COMPONENT_NOTE}`,
  })
  total_outside_components: number | null;
  @ApiPropertyOptional({ example: 500000 }) comp_basic?: number;
}

export class FinancialInformationRowDTO extends PayrollOrgRowDTO {
  @ApiProperty({ example: 'Bank Transfer' }) payment_mode: string;
  @ApiProperty({ example: 'Punjab National Bank' }) bank_name: string;
  @ApiProperty({ example: '2956001234567890' }) account_number: string;
  @ApiProperty({ example: 'Kishore Kumar' }) name_on_the_account: string;
  @ApiProperty({ example: 'PUNB0295800' }) ifsc_code: string;
  @ApiProperty({ example: 'ABCDE1234F' }) pan_number: string;
  @ApiProperty({ example: '1995-04-12', nullable: true }) date_of_birth_on_pan: string | null;
  @ApiProperty({ example: 'KISHORE KUMAR' }) name_on_pan_card: string;
  @ApiProperty({ example: NA }) parent_s_spouse_s_name: string;
  @ApiProperty({ example: '123412341234' }) aadhaar_card_number: string;
  @ApiProperty({ example: NA }) aadhaar_enrolment_no: string;
  @ApiProperty({ example: 'Kishore Kumar' }) name_as_on_aadhaar_card: string;
  @ApiProperty({ example: '1995-04-12', nullable: true }) date_of_birth_on_aadhaar: string | null;
  @ApiProperty({ example: 'Pune, Maharashtra' }) address_on_aadhaar: string;
  @ApiProperty({ example: 'Male' }) gender_on_aadhaar: string;
  @ApiProperty({ example: 'No' }) abry_eligibility: string;
  @ApiProperty({ example: 'Yes' }) pf_details_available: string;
  @ApiProperty({ example: 'MH/BAN/0000064/000/0000123' }) pf_number: string;
  @ApiProperty({ example: '2026-01-01', nullable: true }) pf_date_joined: string | null;
  @ApiProperty({ example: 'Kishore Kumar' }) pf_account_name: string;
  @ApiProperty({ example: '100123456789' }) uan: string;
  @ApiProperty({ example: 'No' }) esi_eligible: string;
  @ApiProperty({ example: '' }) esi_number: string;
  @ApiProperty({ example: 'Maharashtra' }) pt_state: string;
  @ApiProperty({ example: 'Pune' }) pt_registered_location: string;
}

export class PaygroupConfiguredCtcRowDTO extends PayrollEmployeeRowDTO {
  @ApiProperty({ example: '2025-05-15', nullable: true }) date_of_joining: string | null;
  @ApiProperty({ example: 'RT Travels', description: 'Hidden by default, as in Keka.' })
  pay_group: string;
  @ApiProperty({ example: 'Annual' }) remuneration_type: string;
  @ApiProperty({ example: 'Working' }) employment_status: string;
  @ApiProperty({ example: 'QA Engineer' }) job_title: string;
  @ApiProperty({ example: 'QA' }) department: string;
  @ApiProperty({ example: 'TechNova Solutions' }) location: string;
  @ApiProperty({ example: 'First unit' }) business_unit: string;
  @ApiProperty({ example: 'COST CENTRE ONE' }) cost_center: string;
  @ApiProperty({
    example: 1000000,
    nullable: true,
    description: `Part of CTC components. ${COMPONENT_NOTE}`,
  })
  inside_total_a: number | null;
  @ApiProperty({
    example: 50000,
    nullable: true,
    description: 'Outside CTC components (pay group marks them outside the salary structure).',
  })
  outside_total_b: number | null;
  @ApiProperty({ example: 1050000, nullable: true }) total_a_b: number | null;
  @ApiPropertyOptional({ example: 500000 }) comp_basic?: number;
}

export class PerksInformationRowDTO extends PayrollOrgRowDTO {
  @ApiProperty({ example: 'Car Lease' }) perquisite: string;
  @ApiProperty({ example: NA, description: 'HRMS records no perquisite type yet.' })
  perquisite_type: string;
  @ApiProperty({ example: 120000, nullable: true }) amount: number | null;
  @ApiProperty({
    example: null,
    nullable: true,
    description:
      'HRMS does not compute the taxable value of perquisites yet ("Not Available" in files).',
  })
  taxable_amount: number | null;
}

export class SalaryRevisionRowDTO extends PayrollOrgRowDTO {
  @ApiProperty({ example: 1000000, nullable: true }) previous_ctc: number | null;
  @ApiProperty({ example: 1200000, nullable: true }) revised_ctc: number | null;
  @ApiProperty({ example: 20, nullable: true }) percentage_change_in_ctc: number | null;
  @ApiProperty({ example: 200000, nullable: true }) amount_change_in_ctc: number | null;
  @ApiProperty({ example: 950000, nullable: true }) previous_regular_salary: number | null;
  @ApiProperty({ example: 1100000, nullable: true }) revised_regular_salary: number | null;
  @ApiProperty({ example: 15.79, nullable: true }) percentage_change_in_regular_salary:
    number | null;
  @ApiProperty({ example: 150000, nullable: true }) amount_change_in_regular_salary: number | null;
  @ApiProperty({ example: '2026-12-15T09:30:00.000Z', nullable: true }) revised_on_utc:
    string | null;
  @ApiProperty({ example: '2027-07-01', nullable: true }) effective_from: string | null;
  @ApiProperty({ example: 'Shin Chan' }) revised_by: string;
}

export class EmployeeBankDetailsRowDTO {
  @ApiProperty({ example: '21' }) employee_number: string;
  @ApiProperty({ example: 'Gi Hun' }) full_name: string;
  @ApiProperty({ example: faker.string.uuid(), nullable: true, description: 'Links Full Name.' })
  employee_user_id: string | null;
  @ApiProperty({ example: 'Bank Transfer' }) salary_payment_mode: string;
  @ApiProperty({ example: 'Punjab National Bank' }) bank_name: string;
  @ApiProperty({ example: '2956001244444444' }) account_number: string;
  @ApiProperty({ example: 'Song Gi Hun' }) name_on_the_account: string;
  @ApiProperty({ example: 'PUNB0295800' }) ifsc_code: string;
}

// ---------------------------------------------------------------------------
// Paginated responses
// ---------------------------------------------------------------------------

class PayrollReportPageBase {
  @ApiProperty({ example: 2 }) total: number;
  @ApiProperty({ example: 1 }) page: number;
  @ApiProperty({ example: 25 }) limit: number;
  @ApiProperty({ example: 1 }) pages: number;
}

/** Generic page returned by the report service; narrowed per endpoint in Swagger. */
export interface PayrollReportPage {
  list: Record<string, string | number | null>[];
  total: number;
  page: number;
  limit: number;
  pages: number;
}

const FOUND = 'Record successfully found.';

/** Swagger response class for a row DTO: `{ response: { list: Row[], total, ... } }`. */
function pageResponse<T extends object>(row: new () => T, name: string) {
  class Page extends PayrollReportPageBase {
    @ApiProperty({ type: [row] }) list: T[];
  }
  Object.defineProperty(Page, 'name', { value: `${name}Page` });
  class Response extends PaginatedResponseDTO {
    @ApiProperty({ type: Page }) declare response: Page;
    @ApiProperty({ example: FOUND }) declare message: string;
  }
  Object.defineProperty(Response, 'name', { value: `${name}ResponseDTO` });
  return Response;
}

export const BonusStatusResponseDTO = pageResponse(BonusStatusRowDTO, 'BonusStatus');
export const CurrentCtcResponseDTO = pageResponse(CurrentCtcRowDTO, 'CurrentCtc');
export const CurrentRegularSalaryResponseDTO = pageResponse(
  CurrentRegularSalaryRowDTO,
  'CurrentRegularSalary',
);
export const CurrentSalaryStructureResponseDTO = pageResponse(
  CurrentSalaryStructureRowDTO,
  'CurrentSalaryStructure',
);
export const CurrentSalaryWithBonusResponseDTO = pageResponse(
  CurrentSalaryWithBonusRowDTO,
  'CurrentSalaryWithBonus',
);
export const EmployeeCtcResponseDTO = pageResponse(EmployeeCtcRowDTO, 'EmployeeCtc');
export const FinancialInformationResponseDTO = pageResponse(
  FinancialInformationRowDTO,
  'FinancialInformation',
);
export const PaygroupConfiguredCtcResponseDTO = pageResponse(
  PaygroupConfiguredCtcRowDTO,
  'PaygroupConfiguredCtc',
);
export const PerksInformationResponseDTO = pageResponse(PerksInformationRowDTO, 'PerksInformation');
export const SalaryRevisionResponseDTO = pageResponse(SalaryRevisionRowDTO, 'SalaryRevision');
export const EmployeeBankDetailsResponseDTO = pageResponse(
  EmployeeBankDetailsRowDTO,
  'EmployeeBankDetails',
);

// ---------------------------------------------------------------------------
// Catalog and filter options
// ---------------------------------------------------------------------------

export class PayrollReportCatalogRequestDTO extends PaginationRequestDTO {}

export class PayrollReportCatalogItemDTO {
  @ApiProperty({ enum: PayrollReportType, example: PayrollReportType.CURRENT_CTC })
  type: PayrollReportType;
  @ApiProperty({ example: 'Current CTC' }) title: string;
  @ApiProperty({
    example:
      'View current CTC breakup with all Salary Components, Bonuses, Perks and other component Charges.',
  })
  description: string;
  @ApiProperty({
    example: false,
    description:
      'False when HRMS has no data for the report yet (air tickets, bonus revisions, leave advance): it is listed but cannot run, download, be saved as a view or scheduled.',
  })
  available: boolean;
  @ApiProperty({
    example: null,
    nullable: true,
    description: 'Why the report is unavailable, when it is.',
  })
  unavailable_reason: string | null;
  @ApiProperty({ type: [String], example: ['currency', 'pay_group_ids', 'remuneration_type'] })
  filters: string[];
  @ApiProperty({
    type: [String],
    example: [],
    description:
      'Filters that must be set before the report runs ("Please select … and click run").',
  })
  required_filters: string[];
  @ApiProperty({
    type: [String],
    example: ['Employee Number', 'Employee Name', 'Total CTC'],
    description:
      'Standard columns; company salary components and bonus types are added per company.',
  })
  columns: string[];
  @ApiProperty({ type: [String], example: ['xlsx'], description: 'Download formats offered.' })
  formats: string[];
  @ApiProperty({ example: true, description: 'Whether the report can be scheduled by email.' })
  schedulable: boolean;
}

export class PayrollReportCatalogPage extends PayrollReportPageBase {
  @ApiProperty({ type: [PayrollReportCatalogItemDTO] }) list: PayrollReportCatalogItemDTO[];
}

export class PayrollReportCatalogResponseDTO extends PaginatedResponseDTO {
  @ApiProperty({ type: PayrollReportCatalogPage }) declare response: PayrollReportCatalogPage;
  @ApiProperty({ example: FOUND }) declare message: string;
}

export class PayrollFilterOptionDTO {
  @ApiProperty({ example: '3' }) id: string;
  @ApiProperty({ example: 'Payroll Specialist' }) label: string;
}

export class PayrollPayGroupOptionDTO extends PayrollFilterOptionDTO {
  @ApiProperty({ example: 'IN', nullable: true }) country: string | null;
  @ApiProperty({ example: 'INR', nullable: true }) currency: string | null;
}

export class PayrollReportFilterOptionsDTO {
  @ApiProperty({ type: [PayrollFilterOptionDTO], example: [{ id: 'IN', label: 'India' }] })
  countries: PayrollFilterOptionDTO[];
  @ApiProperty({ type: [PayrollFilterOptionDTO], example: [{ id: 'INR', label: 'India Rupee' }] })
  currencies: PayrollFilterOptionDTO[];
  @ApiProperty({
    type: [PayrollPayGroupOptionDTO],
    example: [{ id: faker.string.uuid(), label: 'Reports Group', country: 'IN', currency: 'INR' }],
  })
  payGroups: PayrollPayGroupOptionDTO[];
  @ApiProperty({
    type: [PayrollFilterOptionDTO],
    example: [{ id: PayrollDatePreset.LAST_7_DAYS, label: 'Last 7 days' }],
  })
  datePresets: PayrollFilterOptionDTO[];
  @ApiProperty({
    type: [PayrollFilterOptionDTO],
    example: [{ id: '2027-2028', label: 'APR 2027 - MAR 2028' }],
  })
  financialYears: PayrollFilterOptionDTO[];
  @ApiProperty({
    type: [PayrollFilterOptionDTO],
    example: [{ id: PayrollRemunerationType.ANNUAL, label: 'Annual' }],
  })
  remunerationTypes: PayrollFilterOptionDTO[];
  @ApiProperty({
    type: [PayrollFilterOptionDTO],
    example: [{ id: PayrollAmountFrequency.ANNUALLY, label: 'Annually' }],
  })
  frequencies: PayrollFilterOptionDTO[];
  @ApiProperty({
    type: [PayrollFilterOptionDTO],
    example: [{ id: PayrollEmploymentStatus.WORKING, label: 'Working' }],
  })
  employmentStatuses: PayrollFilterOptionDTO[];
  @ApiProperty({ type: [PayrollFilterOptionDTO] }) jobTitles: PayrollFilterOptionDTO[];
  @ApiProperty({ type: [PayrollFilterOptionDTO] }) costCenters: PayrollFilterOptionDTO[];
  @ApiProperty({ type: [PayrollFilterOptionDTO] }) businessUnits: PayrollFilterOptionDTO[];
  @ApiProperty({ type: [PayrollFilterOptionDTO] }) departments: PayrollFilterOptionDTO[];
  @ApiProperty({ type: [PayrollFilterOptionDTO] }) locations: PayrollFilterOptionDTO[];
}

export class PayrollReportFilterOptionsResponseDTO extends SuccessResponseDTO {
  @ApiProperty({ type: PayrollReportFilterOptionsDTO })
  declare response: PayrollReportFilterOptionsDTO;
  @ApiProperty({ example: FOUND }) declare message: string;
}
