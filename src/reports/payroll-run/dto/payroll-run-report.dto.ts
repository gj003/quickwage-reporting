import { faker } from '@faker-js/faker';
import { ApiProperty, ApiPropertyOptional, IntersectionType, OmitType } from '@nestjs/swagger';
import {
  IsEnum,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  Validate,
  ValidatorConstraint,
  type ValidatorConstraintInterface,
} from 'class-validator';
import {
  PaginatedResponseDTO,
  PaginationRequestDTO,
  SuccessResponseDTO,
} from 'src/common/classes/pagination.dto';
import {
  PAYROLL_REPORT_PERMISSION,
  PayrollDatePreset,
  PayrollFilterOptionDTO,
  PayrollPayGroupOptionDTO,
  PayrollReportFiltersDTO,
} from '../../payroll/dto/payroll-report.dto';

/** Module code stored on payroll run report exports, views and schedules. */
export const REPORT_MODULE_PAYROLL_RUN = 'PAYROLL_RUN';

/** Same HRMS permission as the other payroll reports (Payroll > Payroll Reports). */
export const PAYROLL_RUN_REPORT_PERMISSION = PAYROLL_REPORT_PERMISSION;

// ---------------------------------------------------------------------------
// Enum-like values
// ---------------------------------------------------------------------------

/** Payroll > Reports > Payroll Run Reports, in Keka's order. */
export enum PayrollRunReportType {
  AIR_TICKET_ADVANCE_ACCRUAL = 'air-ticket-advance-accrual-report',
  ANNUAL_COST = 'annual-cost-report',
  ARREAR = 'arrear-report',
  EMPLOYEE_COMPONENT_COMPARE = 'employee-component-compare',
  CONTRIBUTION_DEDUCTION_RECONCILIATION = 'contribution-deduction-reconciliation',
  COST_REPORT = 'cost-report',
  EARNED_BONUS = 'earned-bonus-report',
  EMPLOYEE_PAYROLL_STATUS = 'employee-payroll-status',
  EMPLOYEE_RECONCILIATION = 'employee-reconciliation-report',
  GRATUITY_EXCLUDING_LOP = 'gratuity-excluding-lop-report',
  GRATUITY_MONTHLY_ACCRUAL = 'gratuity-monthly-accrual-liability-report',
  GRATUITY = 'gratuity-report',
  GROSS_COMPONENT_RECONCILIATION = 'gross-component-reconciliation',
  GROUP_WISE_ACTUALS = 'group-wise-actuals-summary',
  HEAD_COUNT = 'head-count-monthly-report',
  LEAVE_ENCASHMENT = 'leave-encashment-report',
  MONTHLY_BATCH_PAYMENT = 'monthly-batch-payment',
  PAY_REGISTER = 'monthly-component-break-up',
  PAY_REGISTER_FINANCIAL = 'monthly-component-break-up-financial-details',
  MONTHLY_COST = 'monthly-cost-report',
  ONE_TIME_DEDUCTIONS = 'one-time-deductions-report',
  ONE_TIME_PAYMENTS = 'one-time-payments-report',
  OVERTIME_PAYMENTS = 'overtime-payments-report',
  JOURNAL_VOUCHER = 'payroll-journal-voucher',
  EXITS_PAYROLL_STATUS = 'payroll-status-exited-employees',
  NEW_JOINEES_PAYROLL_STATUS = 'payroll-status-new-joinees',
  SHIFT_ALLOWANCE_PAYMENTS = 'shift-allowance-payments-report',
}

/** Month dropdown values, as Keka shows them. */
export enum PayrollMonth {
  JAN = 'JAN',
  FEB = 'FEB',
  MAR = 'MAR',
  APR = 'APR',
  MAY = 'MAY',
  JUN = 'JUN',
  JUL = 'JUL',
  AUG = 'AUG',
  SEP = 'SEP',
  OCT = 'OCT',
  NOV = 'NOV',
  DEC = 'DEC',
}

/** Leave Encashment's Date Range presets (Keka offers 7 and 30 days). */
export const RUN_DATE_PRESETS = [
  PayrollDatePreset.LAST_7_DAYS,
  PayrollDatePreset.LAST_30_DAYS,
  PayrollDatePreset.CUSTOM,
] as const;

/** Proof Submission Status dropdown values. */
export const PROOF_SUBMISSION_STATUSES = ['PENDING', 'COMPLETED'] as const;

/** ECR File Type dropdown of the PF Monthly Electronic Return. */
export enum EcrFileType {
  ECR_V2 = 'ECR_V2',
  ARREAR_ECR = 'ARREAR_ECR',
}

/** Consolidated / Regular / Off-Cycle tabs of the PF Monthly Electronic Return. */
export enum PayrollRunTab {
  CONSOLIDATED = 'CONSOLIDATED',
  REGULAR = 'REGULAR',
  OFF_CYCLE = 'OFF_CYCLE',
}

/** Filter keys a payroll run report can accept (see each catalog entry). */
export type PayrollRunFilterKey =
  | 'pf_establishment_id'
  | 'establishment_id'
  | 'states'
  | 'loan_categories'
  | 'ecr_file_type'
  | 'payroll_tab'
  | 'legal_entity_ids'
  | 'proof_submission_status'
  | 'country'
  | 'pay_group_ids'
  | 'year'
  | 'month'
  | 'year_one'
  | 'month_one'
  | 'year_two'
  | 'month_two'
  | 'from_year'
  | 'from_month'
  | 'to_year'
  | 'to_month'
  | 'financial_year'
  | 'bonus_type'
  | 'bonus_cycle'
  | 'date_range'
  | 'employment_status'
  | 'job_title_ids'
  | 'cost_center_ids'
  | 'business_unit_ids'
  | 'department_ids'
  | 'location_ids'
  | 'search'
  | 'column_filters';

const YEAR = /^(19|20)\d{2}$/;
const monthDoc = (what: string) => ({
  enum: PayrollMonth,
  description: `${what} (JAN to DEC).`,
  example: PayrollMonth.APR,
});
const yearDoc = (what: string) => ({
  description: `${what} (YYYY).`,
  example: '2026',
});

/** "2027-2028": consecutive years (same rule as the payroll reports). */
@ValidatorConstraint({ name: 'bonusCycle', async: false })
class BonusCycleConstraint implements ValidatorConstraintInterface {
  validate(value: unknown): boolean {
    const match = typeof value === 'string' ? /^(\d{4})-(\d{4})$/.exec(value) : null;
    return !!match && Number(match[2]) === Number(match[1]) + 1;
  }

  defaultMessage(): string {
    return 'bonus_cycle must be YYYY-YYYY with consecutive years, e.g. 2025-2026 (APR 2025 - MAR 2026)';
  }
}

// ---------------------------------------------------------------------------
// Requests
// ---------------------------------------------------------------------------

/**
 * Filters shared by the payroll run reports. Each report accepts only the
 * filters listed in its catalog entry (GET /reports/payroll-run); others are
 * rejected. Pay groups, payroll months and other options come from
 * GET /reports/payroll-run/filters.
 */
export class PayrollRunReportFiltersDTO extends OmitType(PayrollReportFiltersDTO, [
  'currency',
  'remuneration_type',
  'frequency',
] as const) {
  @ApiPropertyOptional(yearDoc('Year of the payroll month'))
  @IsOptional()
  @Matches(YEAR, { message: 'year must be a 4 digit year' })
  year?: string;

  @ApiPropertyOptional(monthDoc('Payroll month'))
  @IsOptional()
  @IsEnum(PayrollMonth)
  month?: PayrollMonth;

  @ApiPropertyOptional(yearDoc('Year One (comparison reports)'))
  @IsOptional()
  @Matches(YEAR, { message: 'year_one must be a 4 digit year' })
  year_one?: string;

  @ApiPropertyOptional(monthDoc('Month One (comparison reports)'))
  @IsOptional()
  @IsEnum(PayrollMonth)
  month_one?: PayrollMonth;

  @ApiPropertyOptional(yearDoc('Year Two (comparison reports)'))
  @IsOptional()
  @Matches(YEAR, { message: 'year_two must be a 4 digit year' })
  year_two?: string;

  @ApiPropertyOptional(monthDoc('Month Two (comparison reports)'))
  @IsOptional()
  @IsEnum(PayrollMonth)
  month_two?: PayrollMonth;

  @ApiPropertyOptional(yearDoc('From Year (Cost Report)'))
  @IsOptional()
  @Matches(YEAR, { message: 'from_year must be a 4 digit year' })
  from_year?: string;

  @ApiPropertyOptional(monthDoc('From Month (Cost Report)'))
  @IsOptional()
  @IsEnum(PayrollMonth)
  from_month?: PayrollMonth;

  @ApiPropertyOptional(yearDoc('To Year (Cost Report)'))
  @IsOptional()
  @Matches(YEAR, { message: 'to_year must be a 4 digit year' })
  to_year?: string;

  @ApiPropertyOptional(monthDoc('To Month (Cost Report)'))
  @IsOptional()
  @IsEnum(PayrollMonth)
  to_month?: PayrollMonth;

  @ApiPropertyOptional({
    description: 'Earned Bonus Report: the bonus type (Bonus dropdown).',
    example: 'Diwali Bonus',
  })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  bonus_type?: string;

  @ApiPropertyOptional({
    description:
      'Earned Bonus Report: Bonus Cycle, April to March ("2025-2026" is APR 2025 - MAR 2026).',
    example: '2025-2026',
  })
  @IsOptional()
  @Validate(BonusCycleConstraint)
  bonus_cycle?: string;

  @ApiPropertyOptional({
    description: 'Employee Finance Audit Report: comma-separated legal entity ids (UUID).',
    example: faker.string.uuid(),
  })
  @IsOptional()
  @Matches(/^[0-9a-fA-F-]{36}(,[0-9a-fA-F-]{36})*$/, {
    message: 'legal_entity_ids must be a comma-separated list of UUIDs',
  })
  legal_entity_ids?: string;

  @ApiPropertyOptional({
    description: `Proof Submission Report: comma-separated statuses: ${PROOF_SUBMISSION_STATUSES.join(', ')}.`,
    example: 'PENDING',
  })
  @IsOptional()
  @Matches(/^(PENDING|COMPLETED)(,(PENDING|COMPLETED))*$/, {
    message: 'proof_submission_status must be a comma-separated list of: PENDING, COMPLETED',
  })
  proof_submission_status?: string;

  @ApiPropertyOptional({
    description:
      'PF statutory forms: the PF establishment code (PF Establishment ID dropdown, GET /reports/pf-statutory/filters).',
    example: 'DLCPM0012345000',
  })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  pf_establishment_id?: string;

  @ApiPropertyOptional({
    description:
      'ESI statutory forms: the ESI establishment (employer ESI code), from GET /reports/esi-statutory/filters.',
    example: '7845132',
  })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  establishment_id?: string;

  @ApiPropertyOptional({
    description:
      'PT / LWF reports: comma-separated state names (State dropdown), e.g. Tamil Nadu,Maharashtra.',
    example: 'Tamil Nadu',
  })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  states?: string;

  @ApiPropertyOptional({
    description:
      'Loan reports: comma-separated loan categories (Loan Category dropdown), e.g. SALARY_ADVANCE.',
    example: 'SALARY_ADVANCE',
  })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  loan_categories?: string;

  @ApiPropertyOptional({
    enum: EcrFileType,
    description: 'PF Monthly Electronic Return: ECR File Type (ECR V2 or Arrear ECR).',
    example: EcrFileType.ECR_V2,
  })
  @IsOptional()
  @IsEnum(EcrFileType)
  ecr_file_type?: EcrFileType;

  @ApiPropertyOptional({
    enum: PayrollRunTab,
    description:
      'PF Monthly Electronic Return tab: CONSOLIDATED (default, every run of the month), REGULAR or OFF_CYCLE.',
    example: PayrollRunTab.CONSOLIDATED,
  })
  @IsOptional()
  @IsEnum(PayrollRunTab)
  payroll_tab?: PayrollRunTab;
}

/** Run a report: filters plus pagination (page, limit max 500) and column choice. */
export class PayrollRunReportRequestDTO extends IntersectionType(
  PaginationRequestDTO,
  PayrollRunReportFiltersDTO,
) {
  @ApiPropertyOptional({
    description:
      'Comma-separated column keys to return, in display order (GET /reports/payroll-run/{type}/columns, which includes salary component `comp_*` columns). Default: the default visible columns.',
    example: 'employee_number,employee_name,gross_a,comp_basic,total_net_pay',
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
const money = () => faker.number.int({ min: 1000, max: 900000 });

/** Example values per column key; row DTOs pick the keys their report has. */
const EXAMPLES: Record<string, { example: unknown; nullable?: boolean; description?: string }> = {
  employee_number: { example: '87881' },
  employee_name: { example: 'Kishore Kumar' },
  employee_user_id: {
    example: faker.string.uuid(),
    nullable: true,
    description: 'Links Employee Name to the profile (JSON only).',
  },
  date_of_joining: { example: '2026-01-01', nullable: true },
  date_joined: { example: '2026-01-01', nullable: true },
  pay_group: { example: 'Reports Group' },
  legal_entity: { example: 'Keka Technologies Pvt Ltd' },
  country: { example: 'India' },
  employment_status: { example: 'Working' },
  worker_type: { example: 'Permanent' },
  job_title: { example: 'QA Engineer' },
  designation: { example: 'QA Engineer' },
  department: { example: 'QE' },
  sub_department: { example: NA, description: 'HRMS has no sub-departments yet.' },
  location: { example: 'Delhi location' },
  business_unit: { example: 'First unit' },
  cost_center: { example: 'COST CENTRE ONE' },
  gender: { example: 'Male' },
  date_of_birth: { example: '1994-05-12', nullable: true },
  pan_number: { example: 'ABCDE1234F' },
  uan: { example: '100200300400' },
  time_type: { example: 'Full Time' },
  state: { example: 'Delhi' },
  bank: { example: 'HDFC Bank' },
  bank_name: { example: 'HDFC Bank' },
  bank_account_no: { example: '50100012345678' },
  account_number: { example: '50100012345678' },
  ifsc_code: { example: 'HDFC0001234' },
  payment_mode: { example: 'Bank Transfer' },
  esi_number: { example: '3100123456' },
  pf_number: { example: 'DLCPM0012345000' },
  pf_uan_number: { example: '100200300400' },
  payroll_month: { example: 'Apr 2026' },
  month_name: { example: 'Apr - 2026' },
  payroll_type: { example: 'Regular' },
  payable_units: { example: 30, nullable: true },
  lop_days: { example: 0, nullable: true },
  lop_reversal_days: { example: 0, nullable: true },
  remuneration_amount: { example: money(), nullable: true },
  other_earnings: { example: 0 },
  one_time_payments: { example: 0 },
  arrears: { example: 0 },
  gross_a: { example: money() },
  pf_employee: { example: 1800 },
  esi_employee: { example: 0 },
  professional_tax: { example: 200 },
  lwf_employee: { example: 0 },
  total_contributions_b: { example: 2000 },
  total_income_tax: { example: 4120 },
  one_time_deductions: { example: 0 },
  loan_recovery: { example: 0 },
  asset_recovery: { example: 0 },
  total_deductions_c: { example: 4120 },
  bonus: { example: 0 },
  overtime: { example: 0 },
  cash_advance_d: { example: 0, description: 'HRMS payroll does not pay cash advances: always 0.' },
  settlement_against_advance_e: {
    example: 0,
    description: 'HRMS payroll does not settle advances: always 0.',
  },
  total_reimbursements_f: { example: 0 },
  total_net_pay: { example: money() },
  pf_employer: { example: 1800 },
  esi_employer: { example: 0 },
  lwf_employer: { example: 0 },
  total_outside_component_g: { example: 1800 },
  total_cost: { example: money() },
  arrear_details: { example: 'LOP Reversal (Mar 2026): 1,200' },
  gross_pay_one: { example: money(), nullable: true },
  payable_days_one: { example: 31, nullable: true },
  lop_days_one: { example: 0, nullable: true },
  gross_pay_two: { example: money(), nullable: true },
  payable_days_two: { example: 30, nullable: true },
  lop_days_two: { example: 0, nullable: true },
  change: { example: 4.5, nullable: true, description: '% change in gross pay.' },
  reason: { example: 'Salary changed' },
  details: { example: 'Basic: +1,000; HRA: +400' },
  payroll_status: { example: 'Executed' },
  exit_date: { example: '2026-05-26', nullable: true },
  status: { example: 'New Inclusion' },
  deduction_name: { example: 'Canteen Recovery' },
  payment_name: { example: 'Joining Bonus' },
  amount: { example: money() },
  comment: { example: 'One time payment' },
  overtime_month: { example: 'Apr 2026' },
  shift_allowance_month: { example: 'Apr 2026' },
  overtime_hours: { example: 6.5, nullable: true },
  calculated_amount: { example: 1500, nullable: true },
  adjusted_amount: { example: 1500, nullable: true },
  total_amount: { example: 1500 },
  batch_name: { example: 'Non Batched Employees' },
  batch_status: { example: 'Batch Not Created' },
  bank_details: { example: 'HDFC Bank · 50100012345678 · HDFC0001234' },
  salary: { example: money() },
  total_accrued_amount: { example: 25000 },
  payment_status: { example: 'Paid' },
  payout_month: { example: 'Oct 2025' },
  amount_paid: { example: 25000 },
  remaining_amount: { example: 0 },
  date_of_exit: { example: '2026-04-15', nullable: true },
  selected_month: { example: 'Apr 2026' },
  years_of_service: { example: 5.3, nullable: true },
  last_drawn_salary: { example: money(), nullable: true },
  gratuity_payable: { example: money() },
  paid_amount: { example: 0 },
  pay_out_month: { example: 'Apr 2026' },
  leave_type: { example: NA },
  no_of_days: { example: 10, nullable: true },
  leave_encashment_policy: { example: NA },
  components: { example: 'Basic' },
  accounting_code: { example: '4001', nullable: true },
  month_one: { example: 1131957.58, nullable: true },
  month_two: { example: 1228890.35, nullable: true },
  difference: { example: 96932.77 },
  section: { example: 'Earnings' },
  component: { example: 'Basic' },
  serial_number: { example: 1 },
  description: { example: 'Employees processed in Mar 2026' },
  count: { example: 5 },
};

const COMPONENT_NOTE =
  'Salary components of the company appear as extra keys `comp_<code>` (e.g. comp_basic, comp_hra), listed by GET /reports/payroll-run/{type}/columns.';

/** A Swagger row class with the given column keys (examples from EXAMPLES). */
function rowDto(name: string, keys: readonly string[], note?: string) {
  class Row {}
  Object.defineProperty(Row, 'name', { value: `${name}RowDTO` });
  for (const key of keys) {
    const doc = EXAMPLES[key];
    if (!doc) throw new Error(`No example for payroll run column ${key}`);
    // Decorators applied here carry no design:type metadata, so the type is explicit.
    const type = typeof doc.example === 'number' ? Number : String;
    ApiProperty({ ...doc, type, required: true })(Row.prototype, key);
  }
  if (note)
    ApiPropertyOptional({ description: note, example: 1200, type: Number })(
      Row.prototype,
      'comp_basic',
    );
  return Row;
}

const EMPLOYEE = ['employee_number', 'employee_name', 'employee_user_id'] as const;
const ORG = [
  'employment_status',
  'worker_type',
  'job_title',
  'department',
  'sub_department',
  'location',
  'business_unit',
  'cost_center',
] as const;
const ORG_NO_STATUS = ORG.filter((key) => key !== 'employment_status' && key !== 'worker_type');
const PAY_REGISTER_TAIL = [
  'payable_units',
  'lop_days',
  'lop_reversal_days',
  'remuneration_amount',
  'other_earnings',
  'one_time_payments',
  'arrears',
  'gross_a',
  'pf_employee',
  'esi_employee',
  'professional_tax',
  'lwf_employee',
  'total_contributions_b',
  'total_income_tax',
  'one_time_deductions',
  'loan_recovery',
  'asset_recovery',
  'total_deductions_c',
  'bonus',
  'overtime',
  'cash_advance_d',
  'settlement_against_advance_e',
  'total_reimbursements_f',
  'total_net_pay',
] as const;
const COST_TAIL = [
  'pf_employer',
  'esi_employer',
  'lwf_employer',
  'total_outside_component_g',
  'total_cost',
] as const;
const PERSONAL = ['gender', 'date_of_birth'] as const;

/** Column keys of each runnable report, as documented in Swagger (contract-tested). */
export const PAYROLL_RUN_ROW_KEYS: Record<string, readonly string[]> = {
  [PayrollRunReportType.PAY_REGISTER]: [
    ...EMPLOYEE,
    'date_of_joining',
    'pay_group',
    ...ORG,
    ...PERSONAL,
    'payroll_month',
    'payroll_type',
    'pan_number',
    ...PAY_REGISTER_TAIL,
  ],
  [PayrollRunReportType.PAY_REGISTER_FINANCIAL]: [
    ...EMPLOYEE,
    'date_of_joining',
    'pay_group',
    ...ORG,
    ...PERSONAL,
    'pan_number',
    'uan',
    'payroll_month',
    'payroll_type',
    'payment_mode',
    'bank_name',
    'account_number',
    'ifsc_code',
    ...PAY_REGISTER_TAIL,
  ],
  [PayrollRunReportType.MONTHLY_COST]: [
    ...EMPLOYEE,
    'date_of_joining',
    'pay_group',
    ...ORG,
    'designation',
    'payroll_month',
    'payroll_type',
    'pan_number',
    ...PERSONAL,
    ...PAY_REGISTER_TAIL,
    ...COST_TAIL,
  ],
  [PayrollRunReportType.GROUP_WISE_ACTUALS]: [
    ...EMPLOYEE,
    'date_of_joining',
    'worker_type',
    'department',
    'sub_department',
    'location',
    'cost_center',
    ...PERSONAL,
    'pan_number',
    'time_type',
    'designation',
    'state',
    'bank',
    'bank_account_no',
    'ifsc_code',
    'payment_mode',
    'esi_number',
    'pf_number',
    'pf_uan_number',
    'other_earnings',
    'one_time_payments',
    'arrears',
    'gross_a',
    'pf_employee',
    'pf_employer',
    'total_contributions_b',
    'total_income_tax',
    'total_deductions_c',
    'bonus',
    'overtime',
    'cash_advance_d',
    'settlement_against_advance_e',
    'total_reimbursements_f',
    'total_net_pay',
    'total_cost',
  ],
  [PayrollRunReportType.ANNUAL_COST]: [
    ...EMPLOYEE,
    'date_of_joining',
    'pay_group',
    ...ORG,
    'payroll_type',
    'pan_number',
    ...PERSONAL,
    'other_earnings',
    'one_time_payments',
    'arrears',
    'gross_a',
    'pf_employee',
    'esi_employee',
    'professional_tax',
    'lwf_employee',
    'total_contributions_b',
    'total_income_tax',
    'one_time_deductions',
    'loan_recovery',
    'asset_recovery',
    'total_deductions_c',
    'bonus',
    'overtime',
    'cash_advance_d',
    'settlement_against_advance_e',
    'total_reimbursements_f',
    'total_net_pay',
    ...COST_TAIL,
  ],
  [PayrollRunReportType.ARREAR]: [
    ...EMPLOYEE,
    'pay_group',
    ...ORG,
    'pan_number',
    'payroll_month',
    'payroll_type',
    'lop_reversal_days',
    'arrear_details',
    'arrears',
  ],
  [PayrollRunReportType.EMPLOYEE_COMPONENT_COMPARE]: [
    ...EMPLOYEE,
    'employment_status',
    'job_title',
    'department',
    'sub_department',
    'location',
    'business_unit',
    'cost_center',
    'gross_pay_one',
    'payable_days_one',
    'lop_days_one',
    'gross_pay_two',
    'payable_days_two',
    'lop_days_two',
    'change',
    'reason',
    'details',
  ],
  [PayrollRunReportType.EMPLOYEE_PAYROLL_STATUS]: [
    ...EMPLOYEE,
    'date_joined',
    'worker_type',
    'pay_group',
    'month_name',
    'payroll_status',
    'reason',
  ],
  [PayrollRunReportType.EXITS_PAYROLL_STATUS]: [
    ...EMPLOYEE,
    'exit_date',
    'worker_type',
    ...ORG_NO_STATUS,
    'payroll_status',
    'reason',
  ],
  [PayrollRunReportType.NEW_JOINEES_PAYROLL_STATUS]: [
    ...EMPLOYEE,
    'date_of_joining',
    'worker_type',
    ...ORG_NO_STATUS,
    'payroll_status',
    'reason',
  ],
  [PayrollRunReportType.HEAD_COUNT]: [
    ...EMPLOYEE,
    ...ORG_NO_STATUS,
    'date_of_joining',
    'exit_date',
    'status',
  ],
  [PayrollRunReportType.ONE_TIME_PAYMENTS]: [
    ...EMPLOYEE,
    'pay_group',
    ...ORG,
    'pan_number',
    'payment_name',
    'payroll_type',
    'amount',
    'comment',
  ],
  [PayrollRunReportType.ONE_TIME_DEDUCTIONS]: [
    ...EMPLOYEE,
    'pay_group',
    ...ORG,
    'pan_number',
    'deduction_name',
    'payroll_type',
    'amount',
    'comment',
  ],
  [PayrollRunReportType.OVERTIME_PAYMENTS]: [
    ...EMPLOYEE,
    'department',
    'sub_department',
    'location',
    'business_unit',
    'cost_center',
    'overtime_month',
    'payroll_type',
    'overtime_hours',
    'calculated_amount',
    'adjusted_amount',
    'total_amount',
    'details',
  ],
  [PayrollRunReportType.SHIFT_ALLOWANCE_PAYMENTS]: [
    ...EMPLOYEE,
    'pay_group',
    ...ORG,
    'shift_allowance_month',
    'payroll_type',
    'calculated_amount',
    'adjusted_amount',
    'total_amount',
    'details',
  ],
  [PayrollRunReportType.MONTHLY_BATCH_PAYMENT]: [
    'batch_name',
    'batch_status',
    ...EMPLOYEE,
    'job_title',
    'location',
    'month_name',
    'payment_mode',
    'bank_details',
    'salary',
    'department',
    'sub_department',
    'cost_center',
    'employment_status',
  ],
  [PayrollRunReportType.EARNED_BONUS]: [
    ...EMPLOYEE,
    'pay_group',
    ...ORG,
    'total_accrued_amount',
    'payment_status',
    'payout_month',
    'amount_paid',
    'remaining_amount',
  ],
  [PayrollRunReportType.GRATUITY]: [
    ...EMPLOYEE,
    'pay_group',
    'legal_entity',
    'country',
    ...ORG,
    'date_of_joining',
    'date_of_exit',
    'selected_month',
    'years_of_service',
    'last_drawn_salary',
    'gratuity_payable',
    'payment_status',
    'paid_amount',
    'pay_out_month',
  ],
  [PayrollRunReportType.LEAVE_ENCASHMENT]: [
    ...EMPLOYEE,
    'pay_group',
    'legal_entity',
    'country',
    ...ORG,
    'leave_type',
    'no_of_days',
    'leave_encashment_policy',
    'amount',
    'pay_out_month',
  ],
  [PayrollRunReportType.GROSS_COMPONENT_RECONCILIATION]: [
    'components',
    'accounting_code',
    'month_one',
    'month_two',
    'difference',
  ],
  [PayrollRunReportType.CONTRIBUTION_DEDUCTION_RECONCILIATION]: [
    'components',
    'accounting_code',
    'month_one',
    'month_two',
    'difference',
  ],
  [PayrollRunReportType.JOURNAL_VOUCHER]: ['section', 'component', 'accounting_code', 'amount'],
  [PayrollRunReportType.EMPLOYEE_RECONCILIATION]: ['serial_number', 'description', 'count'],
};
PAYROLL_RUN_ROW_KEYS[PayrollRunReportType.COST_REPORT] =
  PAYROLL_RUN_ROW_KEYS[PayrollRunReportType.ANNUAL_COST];

const COMPONENT_REPORTS = new Set<string>([
  PayrollRunReportType.PAY_REGISTER,
  PayrollRunReportType.PAY_REGISTER_FINANCIAL,
  PayrollRunReportType.MONTHLY_COST,
  PayrollRunReportType.GROUP_WISE_ACTUALS,
  PayrollRunReportType.ANNUAL_COST,
  PayrollRunReportType.COST_REPORT,
]);

// ---------------------------------------------------------------------------
// Paginated responses
// ---------------------------------------------------------------------------

export class PayrollRunColumnLabelDTO {
  @ApiProperty({ example: 'month_one' }) key: string;
  @ApiProperty({ example: 'Mar 2026', description: 'Heading for the selected filters.' })
  label: string;
}

export class PayrollRunHeadCountSummaryDTO {
  @ApiProperty({ example: 5 }) total_count: number;
  @ApiProperty({ example: 5 }) new_inclusions: number;
  @ApiProperty({ example: 0 }) new_exclusions: number;
}

class PayrollRunReportPageBase {
  @ApiProperty({ example: 2 }) total: number;
  @ApiProperty({ example: 1 }) page: number;
  @ApiProperty({ example: 25 }) limit: number;
  @ApiProperty({ example: 1 }) pages: number;
  @ApiProperty({
    type: [PayrollRunColumnLabelDTO],
    description:
      'The returned columns with headings for the chosen months (e.g. "Gross Pay-Mar 2026"), in order.',
  })
  columns: PayrollRunColumnLabelDTO[];
}

/** Generic page returned by the report service; narrowed per endpoint in Swagger. */
export interface PayrollRunReportPage {
  list: Record<string, string | number | null>[];
  total: number;
  page: number;
  limit: number;
  pages: number;
  columns: { key: string; label: string }[];
  summary?: Record<string, number>;
}

const FOUND = 'Record successfully found.';

/** Swagger response class: `{ response: { list: Row[], total, ..., columns } }`. */
function pageResponse(type: PayrollRunReportType, name: string) {
  return runPageResponse(
    name,
    PAYROLL_RUN_ROW_KEYS[type],
    COMPONENT_REPORTS.has(type) ? COMPONENT_NOTE : undefined,
    type === PayrollRunReportType.HEAD_COUNT,
  );
}

/** Page response for any report on the payroll run engine (YTD reports use it too). */
export function runPageResponse(
  name: string,
  keys: readonly string[],
  note?: string,
  headCount = false,
  extraKeys: Record<string, { example: unknown; description?: string }> = {},
) {
  for (const [key, doc] of Object.entries(extraKeys)) if (!(key in EXAMPLES)) EXAMPLES[key] = doc;
  const row = rowDto(name, keys, note);
  class Page extends PayrollRunReportPageBase {
    @ApiProperty({ type: [row] }) list: object[];
  }
  if (headCount)
    ApiProperty({
      type: PayrollRunHeadCountSummaryDTO,
      description: 'TOTAL COUNT, NEW INCLUSIONS and NEW EXCLUSIONS for the month.',
    })(Page.prototype, 'summary');
  Object.defineProperty(Page, 'name', { value: `${name}Page` });
  class Response extends PaginatedResponseDTO {
    @ApiProperty({ type: Page }) declare response: Page;
    @ApiProperty({ example: FOUND }) declare message: string;
  }
  Object.defineProperty(Response, 'name', { value: `${name}ResponseDTO` });
  return Response;
}

const T = PayrollRunReportType;
export const PayrollRunResponseDTOs = {
  [T.ANNUAL_COST]: pageResponse(T.ANNUAL_COST, 'AnnualCost'),
  [T.ARREAR]: pageResponse(T.ARREAR, 'ArrearReport'),
  [T.EMPLOYEE_COMPONENT_COMPARE]: pageResponse(T.EMPLOYEE_COMPONENT_COMPARE, 'ComponentCompare'),
  [T.CONTRIBUTION_DEDUCTION_RECONCILIATION]: pageResponse(
    T.CONTRIBUTION_DEDUCTION_RECONCILIATION,
    'ContributionDeductionReconciliation',
  ),
  [T.COST_REPORT]: pageResponse(T.COST_REPORT, 'CostReport'),
  [T.EARNED_BONUS]: pageResponse(T.EARNED_BONUS, 'EarnedBonus'),
  [T.EMPLOYEE_PAYROLL_STATUS]: pageResponse(T.EMPLOYEE_PAYROLL_STATUS, 'EmployeePayrollStatus'),
  [T.EMPLOYEE_RECONCILIATION]: pageResponse(T.EMPLOYEE_RECONCILIATION, 'EmployeeReconciliation'),
  [T.GRATUITY]: pageResponse(T.GRATUITY, 'GratuityReport'),
  [T.GROSS_COMPONENT_RECONCILIATION]: pageResponse(
    T.GROSS_COMPONENT_RECONCILIATION,
    'GrossComponentReconciliation',
  ),
  [T.GROUP_WISE_ACTUALS]: pageResponse(T.GROUP_WISE_ACTUALS, 'GroupWiseActuals'),
  [T.HEAD_COUNT]: pageResponse(T.HEAD_COUNT, 'HeadCountMonthly'),
  [T.LEAVE_ENCASHMENT]: pageResponse(T.LEAVE_ENCASHMENT, 'LeaveEncashment'),
  [T.MONTHLY_BATCH_PAYMENT]: pageResponse(T.MONTHLY_BATCH_PAYMENT, 'MonthlyBatchPayment'),
  [T.PAY_REGISTER]: pageResponse(T.PAY_REGISTER, 'PayRegister'),
  [T.PAY_REGISTER_FINANCIAL]: pageResponse(T.PAY_REGISTER_FINANCIAL, 'PayRegisterFinancial'),
  [T.MONTHLY_COST]: pageResponse(T.MONTHLY_COST, 'MonthlyCost'),
  [T.ONE_TIME_DEDUCTIONS]: pageResponse(T.ONE_TIME_DEDUCTIONS, 'OneTimeDeductions'),
  [T.ONE_TIME_PAYMENTS]: pageResponse(T.ONE_TIME_PAYMENTS, 'OneTimePayments'),
  [T.OVERTIME_PAYMENTS]: pageResponse(T.OVERTIME_PAYMENTS, 'OvertimePayments'),
  [T.JOURNAL_VOUCHER]: pageResponse(T.JOURNAL_VOUCHER, 'JournalVoucher'),
  [T.EXITS_PAYROLL_STATUS]: pageResponse(T.EXITS_PAYROLL_STATUS, 'ExitsPayrollStatus'),
  [T.NEW_JOINEES_PAYROLL_STATUS]: pageResponse(
    T.NEW_JOINEES_PAYROLL_STATUS,
    'NewJoineesPayrollStatus',
  ),
  [T.SHIFT_ALLOWANCE_PAYMENTS]: pageResponse(T.SHIFT_ALLOWANCE_PAYMENTS, 'ShiftAllowancePayments'),
};

// ---------------------------------------------------------------------------
// Catalog and filter options
// ---------------------------------------------------------------------------

export class PayrollRunCatalogItemDTO {
  @ApiProperty({ example: PayrollRunReportType.PAY_REGISTER })
  type: string;
  @ApiProperty({ example: 'Monthly Component Break Up (Pay Register)' }) title: string;
  @ApiProperty({ example: 'Component Break Up for given Month.' }) description: string;
  @ApiProperty({
    example: true,
    description:
      'False when HRMS has no data for the report (air tickets, monthly gratuity accrual): listed but cannot run, download, be saved as a view or scheduled.',
  })
  available: boolean;
  @ApiProperty({ example: null, nullable: true }) unavailable_reason: string | null;
  @ApiProperty({ type: [String], example: ['country', 'pay_group_ids', 'year', 'month'] })
  filters: string[];
  @ApiProperty({
    type: [String],
    example: ['pay_group_ids', 'year', 'month'],
    description:
      'Filters that must be set before the report runs ("Please select … and click run").',
  })
  required_filters: string[];
  @ApiProperty({
    type: [String],
    example: ['Employee Number', 'Employee Name', 'Gross(A)'],
    description: 'Standard columns; company salary components are added per company.',
  })
  columns: string[];
  @ApiProperty({ type: [String], example: ['xlsx'] }) formats: string[];
  @ApiProperty({ example: true }) schedulable: boolean;
  @ApiProperty({
    example: 'view',
    enum: ['view', 'download'],
    description:
      'download: Keka only offers a file for this report ("Click Run to download the report"); it still runs as JSON here.',
  })
  output: 'view' | 'download';
}

class PayrollRunCatalogPage {
  @ApiProperty({ example: 27 }) total: number;
  @ApiProperty({ example: 1 }) page: number;
  @ApiProperty({ example: 25 }) limit: number;
  @ApiProperty({ example: 2 }) pages: number;
  @ApiProperty({ type: [PayrollRunCatalogItemDTO] }) list: PayrollRunCatalogItemDTO[];
}

export class PayrollRunCatalogResponseDTO extends PaginatedResponseDTO {
  @ApiProperty({ type: PayrollRunCatalogPage }) declare response: PayrollRunCatalogPage;
  @ApiProperty({ example: FOUND }) declare message: string;
}

export class PayrollRunPeriodOptionDTO {
  @ApiProperty({ example: faker.string.uuid() }) pay_group_id: string;
  @ApiProperty({ example: '2026' }) year: string;
  @ApiProperty({ enum: PayrollMonth, example: PayrollMonth.APR }) month: PayrollMonth;
  @ApiProperty({ example: 'Apr 2026' }) label: string;
}

export class PayrollRunFilterOptionsDTO {
  @ApiProperty({ type: [PayrollFilterOptionDTO], example: [{ id: 'IN', label: 'India' }] })
  countries: PayrollFilterOptionDTO[];
  @ApiProperty({ type: [PayrollPayGroupOptionDTO] }) payGroups: PayrollPayGroupOptionDTO[];
  @ApiProperty({
    type: [PayrollRunPeriodOptionDTO],
    description:
      'Finalized payroll months per pay group, newest first: the Year and Month dropdowns (Keka lists only finalized months).',
  })
  payrollMonths: PayrollRunPeriodOptionDTO[];
  @ApiProperty({
    type: [PayrollFilterOptionDTO],
    example: [{ id: '2026-2027', label: 'APR 2026 - MAR 2027' }],
    description: 'Financial years with finalized payroll (Annual Cost Report).',
  })
  financialYears: PayrollFilterOptionDTO[];
  @ApiProperty({
    type: [PayrollFilterOptionDTO],
    example: [{ id: 'Diwali Bonus', label: 'Diwali Bonus' }],
  })
  bonusTypes: PayrollFilterOptionDTO[];
  @ApiProperty({
    type: [PayrollFilterOptionDTO],
    example: [{ id: '2025-2026', label: 'APR 2025 - MAR 2026' }],
  })
  bonusCycles: PayrollFilterOptionDTO[];
  @ApiProperty({
    type: [PayrollFilterOptionDTO],
    example: [{ id: PayrollDatePreset.LAST_7_DAYS, label: 'Last 7 days' }],
  })
  datePresets: PayrollFilterOptionDTO[];
  @ApiProperty({ type: [PayrollFilterOptionDTO], example: [{ id: 'WORKING', label: 'Working' }] })
  employmentStatuses: PayrollFilterOptionDTO[];
  @ApiProperty({ type: [PayrollFilterOptionDTO] }) jobTitles: PayrollFilterOptionDTO[];
  @ApiProperty({ type: [PayrollFilterOptionDTO] }) costCenters: PayrollFilterOptionDTO[];
  @ApiProperty({ type: [PayrollFilterOptionDTO] }) businessUnits: PayrollFilterOptionDTO[];
  @ApiProperty({ type: [PayrollFilterOptionDTO] }) departments: PayrollFilterOptionDTO[];
  @ApiProperty({ type: [PayrollFilterOptionDTO] }) locations: PayrollFilterOptionDTO[];
}

export class PayrollRunFilterOptionsResponseDTO extends SuccessResponseDTO {
  @ApiProperty({ type: PayrollRunFilterOptionsDTO }) declare response: PayrollRunFilterOptionsDTO;
  @ApiProperty({ example: FOUND }) declare message: string;
}
