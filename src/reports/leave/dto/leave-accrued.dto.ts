import { ApiProperty, ApiPropertyOptional, IntersectionType } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsEnum, IsInt, IsISO8601, IsOptional, IsString, Matches } from 'class-validator';
import { PaginatedResponseDTO, PaginationRequestDTO } from 'src/common/classes/pagination.dto';
import { HierarchyFilter } from '../filters/hierarchy.filter';

const CSV_IDS = /^\d+(,\d+)*$/;

export class LeaveAccruedFiltersDTO {
  @ApiProperty({
    description: 'CompanyLeavePlanEntity id to scope the report to a single leave plan.',
    example: 1,
  })
  @Type(() => Number)
  @IsInt()
  company_leave_plan_id: number;

  @ApiPropertyOptional({
    description:
      'Comma-separated CompanyLeaveTypeEntity ids (company_leave_types.leave_type_id) to restrict the report to one or more leave types within the plan.',
    example: '12,15',
  })
  @IsOptional()
  @IsString()
  @Matches(CSV_IDS, { message: 'leave_type_ids must be a comma-separated list of integers' })
  leave_type_ids?: string;

  @ApiPropertyOptional({
    description: 'Comma-separated BusinessUnitEntity ids to filter by (e.g. "1,2,5").',
    example: '1,2,5',
  })
  @IsOptional()
  @IsString()
  @Matches(CSV_IDS, { message: 'business_unit_ids must be a comma-separated list of integers' })
  business_unit_ids?: string;

  @ApiPropertyOptional({
    description: 'Comma-separated DepartmentEntity ids to filter by.',
    example: '3,4',
  })
  @IsOptional()
  @IsString()
  @Matches(CSV_IDS, { message: 'department_ids must be a comma-separated list of integers' })
  department_ids?: string;

  @ApiPropertyOptional({
    description: 'Comma-separated HRMS_AddressEntity ids (work locations) to filter by.',
    example: '2,7',
  })
  @IsOptional()
  @IsString()
  @Matches(CSV_IDS, { message: 'location_ids must be a comma-separated list of integers' })
  location_ids?: string;

  @ApiPropertyOptional({
    description: 'Lower bound (inclusive) of the ledger ACCRUED transaction_date. ISO date.',
    example: '2026-01-01',
  })
  @IsOptional()
  @IsISO8601()
  from_date?: string;

  @ApiPropertyOptional({
    description: 'Upper bound (inclusive) of the ledger ACCRUED transaction_date. ISO date.',
    example: '2026-12-31',
  })
  @IsOptional()
  @IsISO8601()
  to_date?: string;

  @ApiPropertyOptional({
    description: 'Free-text search over employee first/last name, emp_id or email.',
  })
  @IsOptional()
  @IsString()
  search?: string;

  @ApiPropertyOptional({
    enum: HierarchyFilter,
    description:
      "DIRECT: employees whose reporting manager is the logged-in user. INDIRECT: employees whose reporting manager's manager is the logged-in user.",
  })
  @IsOptional()
  @IsEnum(HierarchyFilter)
  hierarchy?: HierarchyFilter;

  getBusinessUnitIds(): number[] {
    return this.business_unit_ids ? this.business_unit_ids.split(',').map((v) => Number(v)) : [];
  }

  getLeaveTypeIds(): number[] {
    return this.leave_type_ids ? this.leave_type_ids.split(',').map((v) => Number(v)) : [];
  }

  getDepartmentIds(): number[] {
    return this.department_ids ? this.department_ids.split(',').map((v) => Number(v)) : [];
  }

  getLocationIds(): number[] {
    return this.location_ids ? this.location_ids.split(',').map((v) => Number(v)) : [];
  }
}

export class LeaveAccruedRequestDTO extends IntersectionType(
  PaginationRequestDTO,
  LeaveAccruedFiltersDTO,
) {}

export class LeaveAccruedRowDTO {
  @ApiProperty() employee_number: string;
  @ApiProperty() employee_name: string;
  @ApiProperty() job_title: string;
  @ApiProperty() business_unit: string;
  @ApiProperty() department: string;
  @ApiProperty() sub_department: string;
  @ApiProperty() location: string;
  @ApiProperty() reporting_manager: string;
  @ApiProperty({
    description:
      'Sum of ACCRUED ledger entries in the date range for leave types calculated in DAYS.',
  })
  accrued_days: string;
  @ApiProperty({
    description:
      'Sum of ACCRUED ledger entries in the date range for leave types calculated in HOURS.',
  })
  accrued_hours: string;
}

export class LeaveAccruedResponse {
  @ApiProperty({ type: [LeaveAccruedRowDTO] }) list: LeaveAccruedRowDTO[];
  @ApiProperty() total: number;
  @ApiProperty() page: number;
  @ApiProperty() limit: number;
  @ApiProperty() pages: number;
}

export class LeaveAccruedResponseDTO extends PaginatedResponseDTO {
  @ApiProperty({ type: LeaveAccruedResponse })
  declare response: LeaveAccruedResponse;

  @ApiProperty({
    description: 'Leave Accrued By Team Employees',
    example: 'Record successfully found.',
  })
  declare message: string;
}
