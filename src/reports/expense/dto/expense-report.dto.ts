import { faker } from '@faker-js/faker';
import { ApiProperty, ApiPropertyOptional, IntersectionType } from '@nestjs/swagger';
import { IsOptional, IsString, Matches, MaxLength, Validate, ValidateIf } from 'class-validator';
import { MODULE_NAME, RolePermissionType } from 'src/common/enum';
import type { RequiredPermission } from 'src/auth/auth.decorators';
import {
  PaginatedResponseDTO,
  PaginationRequestDTO,
  SuccessResponseDTO,
  ToDateNotBeforeFromDateConstraint,
} from 'src/common/classes/pagination.dto';

/** Module code stored on expense exports, views and schedules. */
export const REPORT_MODULE_EXPENSE = 'EXPENSE';

/** Permission for every expense report API (the one HRMS uses for expense reports). */
export const EXPENSE_REPORT_PERMISSION: RequiredPermission = {
  module: MODULE_NAME.EXPENSE,
  action: RolePermissionType.VIEW_EXPENSE_DASHBOARD,
};

// ---------------------------------------------------------------------------
// Enum-like values (stored and exchanged as varchar strings)
// ---------------------------------------------------------------------------

export enum ExpenseReportType {
  TRAVEL_DESK_BOOKING_HISTORY = 'travel-desk-booking-history',
  ADVANCE_REQUESTS = 'advance-requests',
  ADVANCE_SETTLEMENTS = 'advance-settlements',
  COST_CENTER_WISE_EXPENSES = 'cost-center-wise-expenses',
  EXPENSE_CATEGORY_SUMMARY = 'expense-category-summary',
  EXPENSE_CLAIMS = 'expense-claims',
  EXPENSE_CLAIM_BREAKUP = 'expense-claim-breakup',
  EXPENSE_CLAIMS_PAID_OUTSIDE_PAYROLL = 'expense-claims-paid-outside-payroll',
  EXPENSE_CLAIMS_YET_TO_BE_PAID_OUTSIDE_PAYROLL = 'expense-claims-yet-to-be-paid-outside-payroll',
  PROJECT_WISE_EXPENSES = 'project-wise-expenses',
}

/** Public status filter vocabulary (Keka labels), mapped to each source table's codes. */
export enum ExpenseReportStatus {
  WAITING_FOR_APPROVAL = 'WAITING_FOR_APPROVAL',
  IN_APPROVAL = 'IN_APPROVAL',
  APPROVED = 'APPROVED',
  REJECTED = 'REJECTED',
  PAID = 'PAID',
  SETTLED = 'SETTLED',
  CANCELLED = 'CANCELLED',
}

export enum ExpensePaymentMode {
  NONE = 'NONE',
  PAYROLL = 'PAYROLL',
  OUTSIDE_PAYROLL = 'OUTSIDE_PAYROLL',
}

/** Filter query parameter names. */
export type ExpenseReportFilterKey =
  | 'date_range'
  | 'status'
  | 'payment_mode'
  | 'currency'
  | 'project_ids'
  | 'cost_center_ids'
  | 'business_unit_ids'
  | 'department_ids'
  | 'location_ids'
  | 'legal_entity_ids'
  | 'search';

const csvOf = (values: string[]) => new RegExp(`^(${values.join('|')})(,(${values.join('|')}))*$`);
const CSV_INTS = /^\d+(,\d+)*$/;
const UUID = '[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}';
const CSV_UUIDS = new RegExp(`^${UUID}(,${UUID})*$`);
const CSV_CODES = /^[A-Za-z0-9_-]{1,64}(,[A-Za-z0-9_-]{1,64})*$/;
const CSV_CURRENCIES = /^[A-Za-z]{3}(,[A-Za-z]{3})*$/;
const ISO_DATE = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;

// ---------------------------------------------------------------------------
// Requests
// ---------------------------------------------------------------------------

/**
 * Filters shared by all expense reports. Each report accepts only the filters
 * listed in its catalog entry (GET /reports/expenses); others are rejected.
 * Multi-select filters are comma-separated.
 */
export class ExpenseReportFiltersDTO {
  @ApiPropertyOptional({
    description:
      'Inclusive start of the report date filter (YYYY-MM-DD). Which date is filtered depends on the report: Submitted On, Paid On, etc.',
    example: '2026-12-01',
  })
  @IsOptional()
  @Matches(ISO_DATE, { message: 'from_date must be a valid date in YYYY-MM-DD format' })
  from_date?: string;

  @ApiPropertyOptional({
    description: 'Inclusive end of the report date filter (YYYY-MM-DD); not before from_date.',
    example: '2026-12-31',
  })
  @IsOptional()
  @Matches(ISO_DATE, { message: 'to_date must be a valid date in YYYY-MM-DD format' })
  @ValidateIf((o: ExpenseReportFiltersDTO) => !!o.from_date && !!o.to_date)
  @Validate(ToDateNotBeforeFromDateConstraint)
  to_date?: string;

  @ApiPropertyOptional({
    description: `Comma-separated statuses: ${Object.values(ExpenseReportStatus).join(', ')}.`,
    example: `${ExpenseReportStatus.APPROVED},${ExpenseReportStatus.PAID}`,
  })
  @IsOptional()
  @Matches(csvOf(Object.values(ExpenseReportStatus)), {
    message: `status must be a comma-separated list of: ${Object.values(ExpenseReportStatus).join(', ')}`,
  })
  status?: string;

  @ApiPropertyOptional({
    description: `Comma-separated payment modes: ${Object.values(ExpensePaymentMode).join(', ')}.`,
    example: ExpensePaymentMode.OUTSIDE_PAYROLL,
  })
  @IsOptional()
  @Matches(csvOf(Object.values(ExpensePaymentMode)), {
    message: `payment_mode must be a comma-separated list of: ${Object.values(ExpensePaymentMode).join(', ')}`,
  })
  payment_mode?: string;

  @ApiPropertyOptional({
    description: 'Comma-separated ISO 4217 currency codes.',
    example: 'INR,KWD',
  })
  @IsOptional()
  @Matches(CSV_CURRENCIES, { message: 'currency must be comma-separated 3-letter codes' })
  currency?: string;

  @ApiPropertyOptional({
    description: 'Comma-separated project ids (UUID) from GET /reports/expenses/filters.',
    example: faker.string.uuid(),
  })
  @IsOptional()
  @Matches(CSV_UUIDS, { message: 'project_ids must be a comma-separated list of UUIDs' })
  project_ids?: string;

  @ApiPropertyOptional({
    description: 'Comma-separated cost center ids from GET /reports/expenses/filters.',
    example: '3,7',
  })
  @IsOptional()
  @Matches(CSV_CODES, { message: 'cost_center_ids must be a comma-separated list of ids' })
  cost_center_ids?: string;

  @ApiPropertyOptional({ description: 'Comma-separated business unit ids.', example: '1,2' })
  @IsOptional()
  @Matches(CSV_INTS, { message: 'business_unit_ids must be a comma-separated list of integers' })
  business_unit_ids?: string;

  @ApiPropertyOptional({ description: 'Comma-separated department ids.', example: '3,4' })
  @IsOptional()
  @Matches(CSV_INTS, { message: 'department_ids must be a comma-separated list of integers' })
  department_ids?: string;

  @ApiPropertyOptional({ description: 'Comma-separated work location ids.', example: '2' })
  @IsOptional()
  @Matches(CSV_INTS, { message: 'location_ids must be a comma-separated list of integers' })
  location_ids?: string;

  @ApiPropertyOptional({
    description: 'Comma-separated legal entity ids (UUID).',
    example: faker.string.uuid(),
  })
  @IsOptional()
  @Matches(CSV_UUIDS, { message: 'legal_entity_ids must be a comma-separated list of UUIDs' })
  legal_entity_ids?: string;

  @ApiPropertyOptional({
    description:
      'Case-insensitive partial match on employee number, name, email and the report reference (claim number, title, ...).',
    example: faker.person.firstName(),
  })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  search?: string;
}

/** Run a report: filters plus pagination (page, limit max 500). */
export class ExpenseReportRequestDTO extends IntersectionType(
  PaginationRequestDTO,
  ExpenseReportFiltersDTO,
) {
  @ApiPropertyOptional({
    description:
      'Comma-separated column keys to return, in display order (see GET /reports/expenses/{type}/columns). Default: all.',
    example: 'employee_number,employee_name,claim_number,status,total_amount',
  })
  @IsOptional()
  @Matches(/^[a-z0-9_]+(,[a-z0-9_]+)*$/, {
    message: 'columns must be a comma-separated list of column keys',
  })
  columns?: string;
}

// ---------------------------------------------------------------------------
// Row DTOs (one per report). Keys match the report definitions' column keys.
// ---------------------------------------------------------------------------

const NA = 'Not Available';
const isoDate = () => faker.date.recent({ days: 30 }).toISOString().slice(0, 10);
const money = () => faker.number.int({ min: 50, max: 5000 });
const personName = () => faker.person.fullName();
const claimNumber = () => `EXPCLM_${faker.string.numeric(4)}`;

export class ExpenseReportEmployeeRowDTO {
  @ApiProperty({ example: faker.string.numeric(4) }) employee_number: string;
  @ApiProperty({ example: personName() }) employee_name: string;
  @ApiProperty({ example: faker.company.name() }) business_unit: string;
  @ApiProperty({ example: 'HR' }) department: string;
  @ApiProperty({ example: NA }) sub_department: string;
  @ApiProperty({ example: faker.location.city() }) location: string;
}

export class ExpenseClaimRowDTO extends ExpenseReportEmployeeRowDTO {
  @ApiProperty({ example: claimNumber() }) claim_number: string;
  @ApiProperty({ example: 'TEST 01 - Pune to Delhi' }) expense_title: string;
  @ApiProperty({ example: 'Paid' }) status: string;
  @ApiProperty({ example: isoDate(), nullable: true }) submitted_on: string | null;
  @ApiProperty({ example: money() }) total_amount: number;
  @ApiProperty({ example: 'INR' }) currency: string;
  @ApiProperty({ example: faker.lorem.sentence() }) description: string;
  @ApiProperty({ example: personName() }) action_taken_by: string;
  @ApiProperty({ example: isoDate(), nullable: true }) action_taken_on: string | null;
  @ApiProperty({ example: faker.lorem.sentence() }) reason: string;
  @ApiProperty({ example: 'Outside Payroll' }) payment_mode: string;
  @ApiProperty({ example: isoDate(), nullable: true }) pay_date: string | null;
  @ApiProperty({ example: '' }) payment_note: string;
}

export class ExpenseClaimPaidOutsidePayrollRowDTO extends ExpenseReportEmployeeRowDTO {
  @ApiProperty({ example: claimNumber() }) claim_number: string;
  @ApiProperty({ example: 'TEST 01 - Pune to Delhi' }) expense_title: string;
  @ApiProperty({ example: isoDate(), nullable: true }) submitted_on: string | null;
  @ApiProperty({ example: 125 }) claimed_amount: number;
  @ApiProperty({ example: 125 }) approved_amount: number;
  @ApiProperty({ example: 0 }) disallowed_amount: number;
  @ApiProperty({ example: 'INR' }) currency: string;
  @ApiProperty({ example: personName() }) action_taken_by: string;
  @ApiProperty({ example: isoDate(), nullable: true }) action_taken_on: string | null;
  @ApiProperty({ example: faker.lorem.sentence() }) reason: string;
  @ApiProperty({ example: isoDate(), nullable: true }) pay_date: string | null;
  @ApiProperty({ example: '' }) payment_note: string;
}

export class ExpenseClaimYetToBePaidRowDTO extends ExpenseReportEmployeeRowDTO {
  @ApiProperty({ example: faker.finance.accountNumber(14) }) bank_account: string;
  @ApiProperty({ example: 'PUNB0295800' }) ifsc_code: string;
  @ApiProperty({ example: claimNumber() }) claim_number: string;
  @ApiProperty({ example: 'TEST 05 - Pending reimbursement' }) expense_title: string;
  @ApiProperty({ example: isoDate(), nullable: true }) submitted_on: string | null;
  @ApiProperty({ example: 61 }) total_amount: number;
  @ApiProperty({ example: 'INR' }) currency: string;
  @ApiProperty({ example: '' }) description: string;
  @ApiProperty({ example: personName() }) action_taken_by: string;
  @ApiProperty({ example: isoDate(), nullable: true }) action_taken_on: string | null;
  @ApiProperty({ example: faker.lorem.sentence() }) reason: string;
  @ApiProperty({ example: isoDate(), nullable: true }) pay_date: string | null;
}

/** Expense item fields shared by the breakup, project-wise and cost-center-wise reports. */
export class ExpenseItemDetailRowDTO extends ExpenseReportEmployeeRowDTO {
  @ApiProperty({ example: claimNumber() }) claim_number: string;
  @ApiProperty({ example: 'Flight to Delhi' }) expense_title: string;
  @ApiProperty({ example: isoDate(), nullable: true }) date_of_expense: string | null;
  @ApiProperty({ example: 'Approved' }) status: string;
  @ApiProperty({ example: 'Air travel' }) expense_category: string;
  @ApiProperty({ example: 'AT' }) expense_code: string;
  @ApiProperty({ example: isoDate(), nullable: true }) submitted_on: string | null;
  @ApiProperty({ example: faker.string.alphanumeric(8) }) billing_number: string;
  @ApiProperty({ example: faker.company.name() }) merchant_name: string;
  @ApiProperty({ example: '', description: 'Distance in KM, for mileage expenses.' })
  distance_km: string;
  @ApiProperty({ example: '' }) rate_per_km: string;
  @ApiProperty({ example: money() }) amount_of_expense: number;
  @ApiProperty({ example: 'INR' }) currency: string;
  @ApiProperty({ example: faker.lorem.sentence() }) comment: string;
  @ApiProperty({ example: '' }) accommodation_place: string;
  @ApiProperty({ example: 'Pune Airport, Pune' }) travel_from: string;
  @ApiProperty({ example: 'Indira Gandhi International Airport' }) travel_to: string;
  @ApiProperty({ example: isoDate(), nullable: true }) from_date: string | null;
  @ApiProperty({ example: isoDate(), nullable: true }) to_date: string | null;
}

export class ExpenseClaimBreakupRowDTO extends ExpenseItemDetailRowDTO {
  @ApiProperty({ example: 'TEST 01 - Pune to Delhi' }) claim_title: string;
  @ApiProperty({ example: personName() }) claim_action_taken_by: string;
  @ApiProperty({ example: isoDate(), nullable: true }) claim_action_taken_on: string | null;
  @ApiProperty({ example: 'One Way' }) trip_type: string;
  @ApiProperty({ example: 'Air' }) mode_of_travel: string;
  @ApiProperty({ example: 'Economy' }) class_of_travel: string;
  @ApiProperty({ example: 1 }) number_of_receipts: number;
}

export class ProjectWiseExpenseRowDTO extends ExpenseItemDetailRowDTO {
  @ApiProperty({ example: 'TEST - Expense Allocation' }) project: string;
  @ApiProperty({ example: 'PRJ-001' }) project_code: string;
}

export class CostCenterWiseExpenseRowDTO extends ExpenseItemDetailRowDTO {
  @ApiProperty({ example: 'Corporate Finance' }) cost_center: string;
}

export class ExpenseCategorySummaryRowDTO extends ExpenseReportEmployeeRowDTO {
  @ApiProperty({ example: 'Air travel' }) expense_category: string;
  @ApiProperty({ example: 'AT' }) expense_code: string;
  @ApiProperty({ example: 220 }) total_amount: number;
  @ApiProperty({ example: 'INR' }) currency: string;
  @ApiProperty({ example: 2 }) total_expenses: number;
}

export class AdvanceRequestRowDTO extends ExpenseReportEmployeeRowDTO {
  @ApiProperty({ example: `ADVREQ_${faker.string.numeric(4)}` }) claim_number: string;
  @ApiProperty({ example: NA }) advance_request_title: string;
  @ApiProperty({ example: faker.lorem.sentence() }) note_or_comment: string;
  @ApiProperty({ example: 'Paid' }) status: string;
  @ApiProperty({ example: isoDate(), nullable: true }) submitted_on: string | null;
  @ApiProperty({ example: NA }) advance_category: string;
  @ApiProperty({ example: NA }) expense_code: string;
  @ApiProperty({ example: NA }) project: string;
  @ApiProperty({ example: NA }) cost_center: string;
  @ApiProperty({ example: 101 }) requested_amount: number;
  @ApiProperty({ example: 'INR' }) currency: string;
  @ApiProperty({ example: NA }) accommodation_place: string;
  @ApiProperty({ example: NA }) travel_from: string;
  @ApiProperty({ example: NA }) travel_to: string;
  @ApiProperty({ example: null, nullable: true }) from_date: string | null;
  @ApiProperty({ example: null, nullable: true }) to_date: string | null;
  @ApiProperty({ example: personName() }) action_taken_by: string;
  @ApiProperty({ example: isoDate(), nullable: true }) action_taken_on: string | null;
  @ApiProperty({ example: faker.lorem.sentence() }) reason: string;
  @ApiProperty({ example: 'Outside Payroll' }) payment_mode: string;
  @ApiProperty({ example: isoDate(), nullable: true }) pay_date: string | null;
  @ApiProperty({ example: '' }) payment_note: string;
}

export class AdvanceSettlementRowDTO extends ExpenseReportEmployeeRowDTO {
  @ApiProperty({ example: `ADVREQ_${faker.string.numeric(4)}` }) claim_number: string;
  @ApiProperty({ example: 'TEST 01 - Local transit' }) expense_claim_title: string;
  @ApiProperty({ example: isoDate(), nullable: true }) submitted_on: string | null;
  @ApiProperty({ example: 101 }) requested_amount: number;
  @ApiProperty({ example: 'INR' }) currency: string;
  @ApiProperty({ example: 'Outside Payroll' }) paid_mode: string;
  @ApiProperty({ example: isoDate(), nullable: true }) paid_on: string | null;
  @ApiProperty({ example: 101 }) amount_on_receipts: number;
  @ApiProperty({ example: 0 }) balance_amount: number;
  @ApiProperty({ example: 'Waiting for approval' }) status: string;
  @ApiProperty({ example: NA }) action_taken_by: string;
  @ApiProperty({ example: null, nullable: true }) action_taken_on: string | null;
  @ApiProperty({ example: NA }) reason: string;
  @ApiProperty({ example: 'None' }) payment_mode: string;
  @ApiProperty({ example: null, nullable: true }) pay_date: string | null;
  @ApiProperty({ example: '' }) payment_note: string;
}

export class TravelDeskBookingHistoryRowDTO extends ExpenseReportEmployeeRowDTO {
  @ApiProperty({ example: 'TEST 03 - Travel Desk simulation' }) advance_request_details: string;
  @ApiProperty({
    example: 25000,
    nullable: true,
    description: 'Estimated travel budget; booking amounts are not tracked separately yet.',
  })
  booking_amount: number | null;
  @ApiProperty({ example: '0/2', description: 'Confirmed / total destination bookings.' })
  confirmed_bookings: string;
  @ApiProperty({ example: 'Approved' }) status: string;
  @ApiProperty({ example: personName() }) last_action_taken_by: string;
  @ApiProperty({ example: isoDate(), nullable: true }) last_action_taken_on: string | null;
}

// ---------------------------------------------------------------------------
// Paginated responses
// ---------------------------------------------------------------------------

class ExpenseReportPageBase {
  @ApiProperty({ example: 42 }) total: number;
  @ApiProperty({ example: 1 }) page: number;
  @ApiProperty({ example: 10 }) limit: number;
  @ApiProperty({ example: 5 }) pages: number;
}

export class ExpenseClaimPage extends ExpenseReportPageBase {
  @ApiProperty({ type: [ExpenseClaimRowDTO] }) list: ExpenseClaimRowDTO[];
}
export class ExpenseClaimPaidOutsidePayrollPage extends ExpenseReportPageBase {
  @ApiProperty({ type: [ExpenseClaimPaidOutsidePayrollRowDTO] })
  list: ExpenseClaimPaidOutsidePayrollRowDTO[];
}
export class ExpenseClaimYetToBePaidPage extends ExpenseReportPageBase {
  @ApiProperty({ type: [ExpenseClaimYetToBePaidRowDTO] }) list: ExpenseClaimYetToBePaidRowDTO[];
}
export class ExpenseClaimBreakupPage extends ExpenseReportPageBase {
  @ApiProperty({ type: [ExpenseClaimBreakupRowDTO] }) list: ExpenseClaimBreakupRowDTO[];
}
export class ProjectWiseExpensePage extends ExpenseReportPageBase {
  @ApiProperty({ type: [ProjectWiseExpenseRowDTO] }) list: ProjectWiseExpenseRowDTO[];
}
export class CostCenterWiseExpensePage extends ExpenseReportPageBase {
  @ApiProperty({ type: [CostCenterWiseExpenseRowDTO] }) list: CostCenterWiseExpenseRowDTO[];
}
export class ExpenseCategorySummaryPage extends ExpenseReportPageBase {
  @ApiProperty({ type: [ExpenseCategorySummaryRowDTO] }) list: ExpenseCategorySummaryRowDTO[];
}
export class AdvanceRequestPage extends ExpenseReportPageBase {
  @ApiProperty({ type: [AdvanceRequestRowDTO] }) list: AdvanceRequestRowDTO[];
}
export class AdvanceSettlementPage extends ExpenseReportPageBase {
  @ApiProperty({ type: [AdvanceSettlementRowDTO] }) list: AdvanceSettlementRowDTO[];
}
export class TravelDeskBookingHistoryPage extends ExpenseReportPageBase {
  @ApiProperty({ type: [TravelDeskBookingHistoryRowDTO] }) list: TravelDeskBookingHistoryRowDTO[];
}

/** Generic page returned by the report service; narrowed per endpoint in Swagger. */
export interface ExpenseReportPage {
  list: Record<string, string | number | null>[];
  total: number;
  page: number;
  limit: number;
  pages: number;
}

const FOUND = 'Record successfully found.';

export class ExpenseClaimResponseDTO extends PaginatedResponseDTO {
  @ApiProperty({ type: ExpenseClaimPage })
  declare response: ExpenseClaimPage;
  @ApiProperty({ example: FOUND }) declare message: string;
}
export class ExpenseClaimPaidOutsidePayrollResponseDTO extends PaginatedResponseDTO {
  @ApiProperty({ type: ExpenseClaimPaidOutsidePayrollPage })
  declare response: ExpenseClaimPaidOutsidePayrollPage;
  @ApiProperty({ example: FOUND }) declare message: string;
}
export class ExpenseClaimYetToBePaidResponseDTO extends PaginatedResponseDTO {
  @ApiProperty({ type: ExpenseClaimYetToBePaidPage })
  declare response: ExpenseClaimYetToBePaidPage;
  @ApiProperty({ example: FOUND }) declare message: string;
}
export class ExpenseClaimBreakupResponseDTO extends PaginatedResponseDTO {
  @ApiProperty({ type: ExpenseClaimBreakupPage }) declare response: ExpenseClaimBreakupPage;
  @ApiProperty({ example: FOUND }) declare message: string;
}
export class ProjectWiseExpenseResponseDTO extends PaginatedResponseDTO {
  @ApiProperty({ type: ProjectWiseExpensePage }) declare response: ProjectWiseExpensePage;
  @ApiProperty({ example: FOUND }) declare message: string;
}
export class CostCenterWiseExpenseResponseDTO extends PaginatedResponseDTO {
  @ApiProperty({ type: CostCenterWiseExpensePage }) declare response: CostCenterWiseExpensePage;
  @ApiProperty({ example: FOUND }) declare message: string;
}
export class ExpenseCategorySummaryResponseDTO extends PaginatedResponseDTO {
  @ApiProperty({ type: ExpenseCategorySummaryPage }) declare response: ExpenseCategorySummaryPage;
  @ApiProperty({ example: FOUND }) declare message: string;
}
export class AdvanceRequestResponseDTO extends PaginatedResponseDTO {
  @ApiProperty({ type: AdvanceRequestPage }) declare response: AdvanceRequestPage;
  @ApiProperty({ example: FOUND }) declare message: string;
}
export class AdvanceSettlementResponseDTO extends PaginatedResponseDTO {
  @ApiProperty({ type: AdvanceSettlementPage }) declare response: AdvanceSettlementPage;
  @ApiProperty({ example: FOUND }) declare message: string;
}
export class TravelDeskBookingHistoryResponseDTO extends PaginatedResponseDTO {
  @ApiProperty({ type: TravelDeskBookingHistoryPage })
  declare response: TravelDeskBookingHistoryPage;
  @ApiProperty({ example: FOUND }) declare message: string;
}

// ---------------------------------------------------------------------------
// Catalog and filter options
// ---------------------------------------------------------------------------

export class ExpenseReportCatalogRequestDTO extends PaginationRequestDTO {}

export class ExpenseReportCatalogItemDTO {
  @ApiProperty({ enum: ExpenseReportType, example: ExpenseReportType.EXPENSE_CLAIMS })
  type: ExpenseReportType;
  @ApiProperty({ example: 'Expense Claim' }) title: string;
  @ApiProperty({ example: 'Claims that are submitted by employees in a given time range.' })
  description: string;
  @ApiProperty({ example: 'Submitted On' }) date_filter_label: string;
  @ApiProperty({
    type: [String],
    example: ['date_range', 'status', 'payment_mode', 'business_unit_ids', 'search'],
  })
  filters: string[];
  @ApiProperty({
    type: [String],
    example: ['Employee Number', 'Employee Name', 'Claim Number', 'Status'],
  })
  columns: string[];
}

export class ExpenseReportCatalogPage extends ExpenseReportPageBase {
  @ApiProperty({ type: [ExpenseReportCatalogItemDTO] }) list: ExpenseReportCatalogItemDTO[];
}

export class ExpenseReportCatalogResponseDTO extends PaginatedResponseDTO {
  @ApiProperty({ type: ExpenseReportCatalogPage }) declare response: ExpenseReportCatalogPage;
  @ApiProperty({ example: FOUND }) declare message: string;
}

export class ExpenseFilterOptionDTO {
  @ApiProperty({ example: '2' }) id: string;
  @ApiProperty({ example: 'Bengal Unit' }) label: string;
}

export class ExpenseReportFilterOptionsDTO {
  @ApiProperty({ type: [ExpenseFilterOptionDTO], example: [{ id: '1', label: 'Bengal Unit' }] })
  businessUnits: ExpenseFilterOptionDTO[];
  @ApiProperty({ type: [ExpenseFilterOptionDTO], example: [{ id: '3', label: 'HR' }] })
  departments: ExpenseFilterOptionDTO[];
  @ApiProperty({
    type: [ExpenseFilterOptionDTO],
    example: [{ id: '2', label: 'Chennai location' }],
  })
  locations: ExpenseFilterOptionDTO[];
  @ApiProperty({
    type: [ExpenseFilterOptionDTO],
    example: [{ id: faker.string.uuid(), label: 'Keka' }],
  })
  legalEntities: ExpenseFilterOptionDTO[];
  @ApiProperty({ type: [ExpenseFilterOptionDTO], example: [{ id: '7', label: 'Corporate' }] })
  costCenters: ExpenseFilterOptionDTO[];
  @ApiProperty({
    type: [ExpenseFilterOptionDTO],
    example: [{ id: faker.string.uuid(), label: 'TEST - Expense Allocation' }],
  })
  projects: ExpenseFilterOptionDTO[];
  @ApiProperty({ type: [ExpenseFilterOptionDTO], example: [{ id: 'INR', label: 'INR' }] })
  currencies: ExpenseFilterOptionDTO[];
  @ApiProperty({
    type: [ExpenseFilterOptionDTO],
    example: [{ id: ExpenseReportStatus.APPROVED, label: 'Approved' }],
  })
  statuses: ExpenseFilterOptionDTO[];
  @ApiProperty({
    type: [ExpenseFilterOptionDTO],
    example: [{ id: ExpensePaymentMode.OUTSIDE_PAYROLL, label: 'Outside Payroll' }],
  })
  paymentModes: ExpenseFilterOptionDTO[];
}

export class ExpenseReportFilterOptionsResponseDTO extends SuccessResponseDTO {
  @ApiProperty({ type: ExpenseReportFilterOptionsDTO })
  declare response: ExpenseReportFilterOptionsDTO;
  @ApiProperty({ example: FOUND }) declare message: string;
}
