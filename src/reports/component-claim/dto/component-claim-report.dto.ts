import { faker } from '@faker-js/faker';
import { ApiProperty, ApiPropertyOptional, IntersectionType, PickType } from '@nestjs/swagger';
import { IsOptional, IsUUID, Matches } from 'class-validator';
import {
  PaginatedResponseDTO,
  PaginationRequestDTO,
  SuccessResponseDTO,
} from 'src/common/classes/pagination.dto';
import {
  PAYROLL_REPORT_PERMISSION,
  PayrollFilterOptionDTO,
  PayrollPayGroupOptionDTO,
} from '../../payroll/dto/payroll-report.dto';
import {
  PayrollRunPeriodOptionDTO,
  PayrollRunReportFiltersDTO,
} from '../../payroll-run/dto/payroll-run-report.dto';

/** Module code stored on component claim report exports, views and schedules. */
export const REPORT_MODULE_COMPONENT_CLAIM = 'COMPONENT_CLAIM';

/** Same HRMS permission as the other payroll reports (Payroll > Payroll Reports). */
export const COMPONENT_CLAIM_REPORT_PERMISSION = PAYROLL_REPORT_PERMISSION;

/**
 * Payroll > Reports > Component Claim Reports. Keka shows two cards per
 * reimbursable component ("Annual <Component> Claim Report" and
 * "<Component>"); here they are two report types and the component is a filter.
 */
export enum ComponentClaimReportType {
  ANNUAL = 'annual-component-claim',
  MONTHLY = 'component-claim',
}

export type ComponentClaimFilterKey =
  | 'component_id'
  | 'pay_group_ids'
  | 'financial_year'
  | 'year'
  | 'month'
  | 'employment_status'
  | 'job_title_ids'
  | 'cost_center_ids'
  | 'business_unit_ids'
  | 'department_ids'
  | 'location_ids'
  | 'search'
  | 'column_filters';

// ---------------------------------------------------------------------------
// Requests
// ---------------------------------------------------------------------------

/**
 * Filters of the component claim reports. The annual report takes a
 * Financial Year, the monthly one a Year and Month; both need the component
 * and a pay group. Options come from GET /reports/component-claims/filters.
 */
export class ComponentClaimReportFiltersDTO extends PickType(PayrollRunReportFiltersDTO, [
  'pay_group_ids',
  'financial_year',
  'year',
  'month',
  'employment_status',
  'job_title_ids',
  'cost_center_ids',
  'business_unit_ids',
  'department_ids',
  'location_ids',
  'search',
  'column_filters',
] as const) {
  @ApiPropertyOptional({
    description:
      'The reimbursable salary component (payroll_salary_component_id), i.e. which card was opened. Required. See `components` in GET /reports/component-claims/filters.',
    example: faker.string.uuid(),
  })
  @IsOptional()
  @IsUUID('all', { message: 'component_id must be a UUID' })
  component_id?: string;
}

/** Run a report: filters plus pagination (page, limit max 500) and column choice. */
export class ComponentClaimReportRequestDTO extends IntersectionType(
  PaginationRequestDTO,
  ComponentClaimReportFiltersDTO,
) {
  @ApiPropertyOptional({
    description:
      'Comma-separated column keys to return, in display order (GET /reports/component-claims/{type}/columns). Default: every column.',
    example: 'employee_number,employee_name,total_accrued,paid_amount,remaining_balance',
  })
  @IsOptional()
  @Matches(/^[a-z0-9_]+(,[a-z0-9_]+)*$/, {
    message: 'columns must be a comma-separated list of column keys',
  })
  columns?: string;
}

// ---------------------------------------------------------------------------
// Rows (keys match the column keys of component-claim-report.query.ts)
// ---------------------------------------------------------------------------

const money = () => faker.number.int({ min: 0, max: 30000 });
const NA = 'Not Available';

const EXAMPLES: Record<string, { example: unknown; nullable?: boolean; description?: string }> = {
  employee_number: { example: 'A1' },
  employee_name: { example: 'Sahir Saxena' },
  employee_user_id: {
    example: faker.string.uuid(),
    description: 'The employee (for links); returned with employee_name, not a column.',
  },
  pay_group: { example: 'GG suppliers' },
  employment_status: { example: 'Working' },
  worker_type: { example: 'Permanent', nullable: true },
  job_title: { example: 'QA Engineer', nullable: true },
  department: { example: 'QA', nullable: true },
  sub_department: { example: NA, description: 'HRMS has no sub departments.' },
  location: { example: 'Delhi location', nullable: true },
  business_unit: { example: 'First unit', nullable: true },
  cost_center: { example: 'COST CENTRE ONE', nullable: true },
  pan_number: { example: 'ABCDE1234F', nullable: true },
  total_accrued: {
    example: money(),
    description: 'The component in finalized payroll of the year.',
  },
  claimed_amount: { example: money(), description: 'Claims of the year, except rejected ones.' },
  paid_amount: { example: money(), description: 'Approved amount of approved / paid claims.' },
  paid_as_taxable_amount: {
    example: 0,
    description: 'Always 0: HRMS does not pay an unclaimed balance as taxable.',
  },
  voided_amount: { example: 0, description: 'Always 0: HRMS does not lapse unclaimed balances.' },
  remaining_balance: { example: money(), description: 'Total Accrued - Paid - Taxable - Voided.' },
  regular_accumulated_amount_for_month: {
    example: money(),
    description: 'The component in the finalized payroll of the month.',
  },
  arrear_accumulated_amount_for_month: {
    example: 0,
    description: 'Always 0: HRMS does not pay arrears per component.',
  },
  total_accumulated_amount_for_month: { example: money() },
  paid_amount_for_month: { example: money() },
  total_unclaimed_amount: {
    example: money(),
    description: 'Accrued up to the month - claimed up to the month (except rejected).',
  },
  unclaimed_amount_action: {
    example: 'Carry Forward',
    description: 'HRMS carries unclaimed balances forward.',
  },
  pending_claim_amount_in_month: { example: money() },
};

const EMPLOYEE = [
  'employee_number',
  'employee_name',
  'employee_user_id',
  'pay_group',
  'employment_status',
  'worker_type',
  'job_title',
  'department',
  'sub_department',
  'location',
  'business_unit',
  'cost_center',
] as const;

export const COMPONENT_CLAIM_ROW_KEYS: Record<ComponentClaimReportType, readonly string[]> = {
  [ComponentClaimReportType.ANNUAL]: [
    ...EMPLOYEE,
    'pan_number',
    'total_accrued',
    'claimed_amount',
    'paid_amount',
    'paid_as_taxable_amount',
    'voided_amount',
    'remaining_balance',
  ],
  [ComponentClaimReportType.MONTHLY]: [
    ...EMPLOYEE,
    'regular_accumulated_amount_for_month',
    'arrear_accumulated_amount_for_month',
    'total_accumulated_amount_for_month',
    'paid_amount_for_month',
    'total_unclaimed_amount',
    'unclaimed_amount_action',
    'pending_claim_amount_in_month',
  ],
};

function rowDto(name: string, keys: readonly string[]) {
  class Row {}
  Object.defineProperty(Row, 'name', { value: `${name}RowDTO` });
  for (const key of keys) {
    const doc = EXAMPLES[key];
    if (!doc) throw new Error(`No example for component claim column ${key}`);
    // Decorators applied here carry no design:type metadata, so the type is explicit.
    const type = typeof doc.example === 'number' ? Number : String;
    ApiProperty({ ...doc, type, required: true })(Row.prototype, key);
  }
  return Row;
}

export class ComponentClaimColumnLabelDTO {
  @ApiProperty({ example: 'total_accrued' }) key: string;
  @ApiProperty({ example: 'Total Accrued' }) label: string;
}

/** Generic page returned by the report service; narrowed per endpoint in Swagger. */
export interface ComponentClaimReportPage {
  list: Record<string, string | number | null>[];
  total: number;
  page: number;
  limit: number;
  pages: number;
  title: string;
  component: { id: string; code: string; name: string };
  columns: { key: string; label: string }[];
}

class ComponentClaimComponentDTO {
  @ApiProperty({ example: faker.string.uuid() }) id: string;
  @ApiProperty({ example: 'CREATED_REIMBURSABLE' }) code: string;
  @ApiProperty({ example: 'Created Reimbursable' }) name: string;
}

const FOUND = 'Record successfully found.';

function pageResponse(type: ComponentClaimReportType, name: string, title: string) {
  const row = rowDto(name, COMPONENT_CLAIM_ROW_KEYS[type]);
  class Page {
    @ApiProperty({ type: [row] }) list: object[];
    @ApiProperty({ example: 4 }) total: number;
    @ApiProperty({ example: 1 }) page: number;
    @ApiProperty({ example: 25 }) limit: number;
    @ApiProperty({ example: 1 }) pages: number;
    @ApiProperty({ example: title, description: 'Dialog title for the component.' })
    title: string;
    @ApiProperty({ type: ComponentClaimComponentDTO }) component: ComponentClaimComponentDTO;
    @ApiProperty({ type: [ComponentClaimColumnLabelDTO] }) columns: ComponentClaimColumnLabelDTO[];
  }
  Object.defineProperty(Page, 'name', { value: `${name}Page` });
  class Response extends PaginatedResponseDTO {
    @ApiProperty({ type: Page }) declare response: Page;
    @ApiProperty({ example: FOUND }) declare message: string;
  }
  Object.defineProperty(Response, 'name', { value: `${name}ResponseDTO` });
  return Response;
}

export const ComponentClaimResponseDTOs = {
  [ComponentClaimReportType.ANNUAL]: pageResponse(
    ComponentClaimReportType.ANNUAL,
    'AnnualComponentClaim',
    'Annual Created Reimbursable Claim Report',
  ),
  [ComponentClaimReportType.MONTHLY]: pageResponse(
    ComponentClaimReportType.MONTHLY,
    'MonthlyComponentClaim',
    'Created Reimbursable',
  ),
};

// ---------------------------------------------------------------------------
// Catalog and filter options
// ---------------------------------------------------------------------------

export class ComponentClaimCatalogItemDTO {
  @ApiProperty({ enum: ComponentClaimReportType, example: ComponentClaimReportType.ANNUAL })
  type: ComponentClaimReportType;
  @ApiProperty({ example: faker.string.uuid(), description: 'Pass as component_id.' })
  component_id: string;
  @ApiProperty({ example: 'CREATED_REIMBURSABLE' }) component_code: string;
  @ApiProperty({ example: 'Created Reimbursable' }) component_name: string;
  @ApiProperty({ example: 'Annual Created Reimbursable Claim Report' }) title: string;
  @ApiProperty({
    example: 'View annual reimbursable component statement for selected financial year.',
  })
  description: string;
  @ApiProperty({ example: 'Created Reimbursable Annual Statement .' }) subtitle: string;
  @ApiProperty({ type: [String], example: ['component_id', 'pay_group_ids', 'financial_year'] })
  filters: string[];
  @ApiProperty({ type: [String], example: ['component_id', 'pay_group_ids', 'financial_year'] })
  required_filters: string[];
  @ApiProperty({ type: [String], example: ['Employee Number', 'Total Accrued'] })
  columns: string[];
  @ApiProperty({ type: [String], example: ['xlsx'] }) formats: string[];
  @ApiProperty({ example: true }) schedulable: boolean;
  @ApiProperty({
    example: true,
    description: 'False for an inactive component (kept for history).',
  })
  active: boolean;
}

class ComponentClaimCatalogPage {
  @ApiProperty({ example: 4 }) total: number;
  @ApiProperty({ example: 1 }) page: number;
  @ApiProperty({ example: 25 }) limit: number;
  @ApiProperty({ example: 1 }) pages: number;
  @ApiProperty({ type: [ComponentClaimCatalogItemDTO] }) list: ComponentClaimCatalogItemDTO[];
}

export class ComponentClaimCatalogResponseDTO extends PaginatedResponseDTO {
  @ApiProperty({ type: ComponentClaimCatalogPage }) declare response: ComponentClaimCatalogPage;
  @ApiProperty({ example: FOUND }) declare message: string;
}

export class ComponentClaimComponentOptionDTO extends PayrollFilterOptionDTO {
  @ApiProperty({ example: 'CREATED_REIMBURSABLE' }) code: string;
  @ApiProperty({ example: true }) active: boolean;
}

export class ComponentClaimFinancialYearOptionDTO extends PayrollFilterOptionDTO {
  @ApiProperty({
    type: [String],
    example: [faker.string.uuid()],
    description: 'Pay groups with finalized payroll in the year (Keka lists per pay group).',
  })
  pay_group_ids: string[];
}

export class ComponentClaimFilterOptionsDTO {
  @ApiProperty({
    type: [ComponentClaimComponentOptionDTO],
    description:
      'Reimbursable components (claims allowed: allow_employee_level_override), as on the claims screen.',
  })
  components: ComponentClaimComponentOptionDTO[];
  @ApiProperty({ type: [PayrollPayGroupOptionDTO] }) payGroups: PayrollPayGroupOptionDTO[];
  @ApiProperty({
    type: [PayrollRunPeriodOptionDTO],
    description: 'Finalized payroll months per pay group, newest first (Year / Month).',
  })
  payrollMonths: PayrollRunPeriodOptionDTO[];
  @ApiProperty({
    type: [ComponentClaimFinancialYearOptionDTO],
    description: 'Financial years with finalized payroll, newest first.',
  })
  financialYears: ComponentClaimFinancialYearOptionDTO[];
  @ApiProperty({ type: [PayrollFilterOptionDTO], example: [{ id: 'WORKING', label: 'Working' }] })
  employmentStatuses: PayrollFilterOptionDTO[];
  @ApiProperty({ type: [PayrollFilterOptionDTO] }) jobTitles: PayrollFilterOptionDTO[];
  @ApiProperty({ type: [PayrollFilterOptionDTO] }) costCenters: PayrollFilterOptionDTO[];
  @ApiProperty({ type: [PayrollFilterOptionDTO] }) businessUnits: PayrollFilterOptionDTO[];
  @ApiProperty({ type: [PayrollFilterOptionDTO] }) departments: PayrollFilterOptionDTO[];
  @ApiProperty({ type: [PayrollFilterOptionDTO] }) locations: PayrollFilterOptionDTO[];
}

export class ComponentClaimFilterOptionsResponseDTO extends SuccessResponseDTO {
  @ApiProperty({ type: ComponentClaimFilterOptionsDTO })
  declare response: ComponentClaimFilterOptionsDTO;
  @ApiProperty({ example: FOUND }) declare message: string;
}
