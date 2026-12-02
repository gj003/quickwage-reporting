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
