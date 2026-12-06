// src/common/interface/index.ts

import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsNumber, Min } from 'class-validator';
import { PlanApplicabilityCriteriaType } from '../enum';
import { PayrollEmployeeCalculationEntity } from 'src/database/entities/payroll-employee-calculation.entity';

export class APIResponseDTO {
  @ApiProperty({ example: 200 })
  statusCode: number;

  @ApiProperty({ example: true })
  status: boolean;

  @ApiProperty({ description: 'Response payload' })
  response: any;

  @ApiProperty({ example: 'Success' })
  message: string;

  @ApiProperty({ example: new Date().toISOString() })
  timestamp: string;
}

export class ErrorResponseDTO {
  @ApiProperty({ example: 401 })
  statusCode: number;

  @ApiProperty({ example: false })
  status: boolean;

  @ApiProperty({ example: null, nullable: true })
  response: any;

  @ApiProperty({ example: 'Invalid credentials.' })
  message: string;

  @ApiProperty({ example: new Date().toISOString() })
  timestamp: string;
}

export class paginationRequestDTO {
  @ApiPropertyOptional({ default: 1 })
  @Type(() => Number)
  @IsNumber()
  @Min(1)
  page: number = 1;

  @ApiPropertyOptional({ default: 10 })
  @Type(() => Number)
  @IsNumber()
  @Min(1)
  limit: number = 10;

  /** Calculates number of records to skip */
  get skip(): number {
    return (this.page - 1) * this.limit;
  }
}

export class PaginatedResponseDTO {
  @ApiProperty({ type: [Object] })
  list: object[];

  @ApiProperty()
  total: number;

  @ApiProperty()
  page: number;

  @ApiProperty()
  limit: number;

  @ApiProperty()
  pages: number;
}

// Each field configuration
export class IDCardFieldConfig {
  visible: boolean;
  mandatory: boolean;
  editable: boolean;
  show_in_digital_id: boolean;
}

// All fields supported
export class IDCardFields {
  employee_id: IDCardFieldConfig;
  full_name: IDCardFieldConfig;
  designation: IDCardFieldConfig;
  department: IDCardFieldConfig;
  blood_group: IDCardFieldConfig;
  phone_number: IDCardFieldConfig;
  joining_date: IDCardFieldConfig;
}

// Access settings
export class IDCardAccess {
  enable_digital_id_card: boolean;
  show_in_employee_dashboard: boolean;
  mobile_app_access: boolean;
  allow_pdf_download: boolean;
}

export class LeavePlanApplicabilityRuleResponse {
  criteria_type: PlanApplicabilityCriteriaType;
  criteria_value_ids: (string | number)[];
}

export class LeavePlanLeaveTypeApprovalResponse {
  approval_role_ids: string[];
  approver_user_ids: string[];
}

export class OrganizationProviderConfigDTO {
  auth_mode: string;
  encrypted_credentials: string;
  enabled: boolean;
  mail_enabled: boolean;
}

/** Immutable calculation values approved for a single monthly document. */
export type CombinedPayslipSnapshotDTO = Pick<
  PayrollEmployeeCalculationEntity,
  | 'gross_earnings'
  | 'total_deductions'
  | 'net_pay'
  | 'employer_contributions'
  | 'component_breakup'
  | 'calculation_json'
  | 'payroll_type'
> & { source_calculation_ids: string[]; source_run_ids: string[] };

export class InterviewInvitationSnapshotDTO {
  subject: string;
  body: string;
  timeZone: string;
}
export class PreparedInterviewInvitationDTO {
  invitationEmail: InterviewInvitationSnapshotDTO | null;
  invitationEmailStatus: string;
}

export class SettlementDeductionRecovery {
  deduction_key: string;
  payable_key: string;
  payroll_run_id: string;
  action: string;
  amount: number;
}

export class AttendanceResult {
  actual_lop_days?: number;
  lop_adjustment_days?: number;
  adjusted_lop_days?: number;
  lop_reversal_days?: number;
  paid_non_working_days?: number;
  total_calendar_days: number;
  payable_calendar_days: number;
  working_days: number;
  present_days: number;
  half_days: number;
  paid_leave_days: number;
  unpaid_leave_days: number;
  lop_days: number;
  payable_days: number;
  late_marks: number;
  early_exits: number;
  overtime_hours: number;
  overtime_amount: number;
  penalty_amount: number;
  regularized_days: number;
}

export class ComponentBreakup {
  component_code: string;
  component_name: string;
  amount: number;
  prorated_amount: number;
  calculation_type: string;
  is_taxable: boolean;
  section_name?: string | null;
  sick_leave_deduction?: number;
}

export class EmployeePayrollCalculation {
  lop_reversal_amount?: number;
  adhoc_payment?: number;
  adhoc_deduction?: number;
  adhoc_input_ids?: string[];
  employee_id: string;
  payroll_type: 'NORMAL' | 'FNF';
  monthly_ctc: number;
  gross_earnings: number;
  attendance_deduction: number;
  leave_deduction: number;
  tax_deduction: number;
  statutory_deduction: number;
  overtime_earning: number;
  attendance_penalty: number;
  expense_reimbursement: number;
  travel_reimbursement: number;
  reimbursement_amount: number;
  bonus_payout: number;
  asset_recovery: number;
  loan_recovery: number;
  leave_encashment: number;
  notice_recovery: number;
  notice_buyout: number;
  gratuity: number;
  net_pay: number;
  employer_contributions: number;
  company_payable_to_employee: number;
  employee_payable_to_company: number;
  attendance: AttendanceResult;
  component_breakup: ComponentBreakup[];
  claim_ids: string[];
  bonus_ids: string[];
  recovery_ids: string[];
  calculation_json: Record<string, unknown>;
}

export class SettlementLine {
  payment_type_id?: string;
  payment_type_source?: string;
  kind?: string;
  is_taxable?: boolean;
  tax_exempt_amount?: number;
  employer_amount?: number;
  key: string;
  label: string;
  category: string;
  direction: string;
  amount: number;
  comment?: string;
}

export class SettlementAllocation {
  line_key: string;
  payroll_run_id: string;
  amount: number;
}

export class SettlementAudit {
  action: string;
  actor_id: string;
  version: number;
  comment?: string;
}

export class SettlementRecoveryRecord {
  payroll_run_id: string;
  amount: number;
  reference: string;
  recorded_by: string;
  recorded_on: string;
}

export class SettlementRemovedEntry {
  line: SettlementLine;
  removed_by: string;
  removed_on: string;
}

export class SettlementGratuity {
  eligible: boolean;
  covered_under_act: boolean;
  death_or_disablement: boolean;
  mode: string;
  manual_amount?: number;
  salary_basis?: number;
  earlier_exemption: number;
  entirely_taxable: boolean;
}

export class SettlementGratuityResult {
  completed_years: number;
  formula_years: number;
  remaining_months: number;
  remaining_days: number;
  eligible_by_service: boolean;
  salary_basis: number;
  formula: string;
  amount: number;
  exempt_amount: number;
  taxable_amount: number;
  salary_months_available: number;
}

export class SettlementOverride {
  component: string;
  employee_amount?: number | null;
  employer_amount?: number | null;
}

export class SettlementOverrideResult {
  component: string;
  projected_employee: number;
  projected_employer: number;
  final_employee: number;
  final_employer: number;
  overridden: boolean;
}

export class SettlementFinancialOptions {
  gratuity?: SettlementGratuity;
  notice_action?: string;
  notice_amount?: number;
  overrides?: SettlementOverride[];
}

export class SettlementNotice {
  required_days: number;
  served_days: number;
  short_days: number;
  suggested_amount: number;
  source_available: boolean;
}

export class SettlementComponent {
  group?: string;
  selectable?: boolean;
  key: string;
  label: string;
  category: string;
  direction: string;
  amount: number;
  available_days?: number;
  daily_rate?: number;
}

export class SettlementFinancialGroup {
  key: string;
  label: string;
  items: SettlementComponent[];
}

export class SettlementSelection {
  key: string;
  value: number;
}

export class SaveSettlementSection {
  version: number;
  financial?: SettlementFinancialOptions;
  lop_adjust_days?: number;
  selections?: SettlementSelection[];
  lines?: SettlementLine[];
  comment?: string;
}

export class SettlementSection {
  groups?: SettlementFinancialGroup[];
  gratuity?: SettlementGratuityResult;
  notice?: SettlementNotice;
  overrides?: SettlementOverrideResult[];
  category: string;
  version: number;
  status: string;
  period_days: number;
  actual_lop: number;
  final_lop: number;
  has_leave_plan: boolean;
  items: SettlementComponent[];
  warnings: string[];
  saved?: SettlementSectionState;
}

export class SettlementSectionState {
  version: number;
  saved_on: string;
  saved_by: string;
  source: SettlementSection;
  values: SaveSettlementSection;
}

export class JobLocationPositions {
  location: string;
  start_hire_date: string;
  target_hire_date: string;
  positions: number;
}

export class JobHiringFlowStage {
  hiring_stage_id: string;
  name: string;
  order: number;
  type: string;
}

export class JobHiringFlow {
  hiring_flow_id: string;
  name: string;
  is_default: boolean;
  stages: JobHiringFlowStage[];
}

export class JobListingCollaboratorSummary {
  job_listing_collaborator_id: string;
  user_id: string;
  designation_id?: number | null;
  designation_text?: string | null;
  status: import('../enum').JobListingCollaboratorStatus;
  created_at: Date;
}

export class JobVersionPublication {
  channel: import('../enum').JobPublicationChannel;
  status: import('../enum').JobPublicationStatus;
  is_published: boolean;
  published_at: Date | null;
}

export class JobVersionDefinition {
  version_number: number;
  location_positions: JobLocationPositions[];
  job_listing_id: string;
  job_code: string;
  company_id: string;
  created_by: string;
  status: import('../enum').JobListingStatus;
  job_title: string;
  employment_type: import('../enum').JobListingEmploymentType;
  department_id?: number | null;
  experience_level: string;
  location: string;
  remote_work_available: boolean;
  urgent_hiring: boolean;
  start_hire_date?: string | null;
  target_hire_date?: string | null;
  no_of_positions: number;
  hiring_flow?: JobHiringFlow | null;
  job_description?: string | null;
  requirements?: string[] | null;
  min_salary?: number | null;
  max_salary?: number | null;
  currency?: string | null;
  show_salary_range: boolean;
  benefits_and_perks?: string[] | null;
  skills?: string[] | null;
  collaborators: JobListingCollaboratorSummary[];
  created_at: Date;
  updated_at: Date;
  publication_channels: JobVersionPublication[];
  hiring_flow_id?: string | null;
  hiring_manager_id?: string | null;
  recruiter_ids?: string[] | null;
  interview_panel_ids?: string[] | null;
  allow_employee_referrals: boolean;
  allow_employee_applications: boolean;
  require_scorecard_to_advance: boolean;
  auto_reject_inactive_days?: number | null;
}

export class WorkHoursShortageRule {
  less_than_percentage: number;
  deduction_value: number;
}

export class LateArrivalRules {
  is_enabled?: boolean;
  penalty_basis?: import('../enum').LateArrivalPenaltyBasis;
  grace_period?: number;
  exempt_value?: number;
  exempt_period?: import('../enum').ExemptPeriodType;
  deduction_days?: number;
  incident_threshold?: number;
  ignore_if_hours_completed?: boolean;
  hours_completion_type?: import('../enum').NoShowThresholdType;
  penalise_if_total_late_hours_exceeded?: boolean;
  apply_penalty_for_missing_logs?: boolean;
}

export class NoAttendanceRules {
  is_enabled?: boolean;
  deduction_per_day?: number;
  is_no_show_enabled?: boolean;
  no_show_threshold_value?: number;
  no_show_threshold_type?: import('../enum').NoShowThresholdType;
  no_show_deduction_per_day?: number;
  is_sandwich_holiday_enabled?: boolean;
  sandwich_holiday_condition?: import('../enum').SandwichCondition;
  sandwich_holiday_threshold_days?: number;
  is_sandwich_weekoff_enabled?: boolean;
  sandwich_weekoff_condition?: import('../enum').SandwichCondition;
  sandwich_weekoff_threshold_days?: number;
  sandwich_holiday_ignore_half_day_leave?: boolean;
  sandwich_weekoff_ignore_half_day_leave?: boolean;
}

export class WorkHoursRules {
  is_enabled?: boolean;
  tracking_type?: import('../enum').NoShowThresholdType;
  tracking_period?: import('../enum').TrackingPeriodType;
  shortage_rules?: WorkHoursShortageRule[];
  ignore_outside_shift_hours?: boolean;
  apply_penalty_for_missing_logs?: boolean;
}

export class MissingLogsRules {
  is_enabled?: boolean;
  exempt_value?: number;
  exempt_period?: import('../enum').ExemptPeriodType;
  deduction_type?: import('../enum').MissingLogsDeductionType;
  deduction_value?: number;
  per_missing_logs_days?: number;
  is_ignore_enabled?: boolean;
  ignore_threshold_type?: import('../enum').NoShowThresholdType;
  ignore_threshold_percentage?: number;
}

export class OfferBenefit {
  name: string;
  amount?: number;
  description?: string;
}

export class OfferLetter {
  template_id?: string;
  file_url?: string;
}

export class OfferWorkflow {
  generated_by?: string;
  approval_by?: string[];
  signature_by?: string[];
}

export class OfferDetails {
  legal_entity_id?: string;
  designation_id?: number;
  worker_type?: import('../enum').JobDetailEmpType;
  business_unit_id?: number;
  department_id?: number;
  location?: string;
  reporting_manager_id?: string;
  joining_date?: string;
  offer_valid_until?: string;
  pay_group_id?: string;
  remuneration_type?: string;
  salary?: number;
  structure_type?: string;
  bonuses?: OfferBenefit[];
  perks?: OfferBenefit[];
  offer_letter?: OfferLetter;
  workflow?: OfferWorkflow;
  contact_person_id?: string;
}

export class OfferDecision {
  actor_id: string;
  decision: string;
  comment: string;
  decided_at: string;
}
