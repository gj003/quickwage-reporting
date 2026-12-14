import { ApiProperty, ApiPropertyOptional, IntersectionType } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsEnum, IsInt, IsISO8601, IsOptional, IsString, Matches } from 'class-validator';
import { PaginatedResponseDTO, PaginationRequestDTO } from 'src/common/classes/pagination.dto';
import { LeaveStatus } from 'src/common/enum';
import { HierarchyFilter } from '../filters/hierarchy.filter';

const CSV_IDS = /^\d+(,\d+)*$/;

export class CompOffRequestFiltersDTO {
  @ApiProperty({
    description: 'CompanyLeavePlanEntity id to scope the report to a single leave plan.',
    example: 1,
  })
  @Type(() => Number)
  @IsInt()
  company_leave_plan_id: number;

  @ApiPropertyOptional({
    description: 'Comma-separated company_leave_type_id values (comp-off types) to filter by.',
    example: '1,2',
  })
  @IsOptional()
  @IsString()
  @Matches(CSV_IDS, { message: 'leave_type_ids must be a comma-separated list of integers' })
  leave_type_ids?: string;

  @ApiPropertyOptional({
    description: 'Comma-separated LeaveStatus values to filter by.',
    example: 'APPROVED,PENDING',
  })
  @IsOptional()
  @IsString()
  status?: string;

  @ApiPropertyOptional({
    description: 'Comma-separated BusinessUnitEntity ids to filter by.',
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
    description: 'Lower bound (inclusive) of the comp-off request start_date. ISO date.',
    example: '2026-01-01',
  })
  @IsOptional()
  @IsISO8601()
  from_date?: string;

  @ApiPropertyOptional({
    description: 'Upper bound (inclusive) of the comp-off request end_date. ISO date.',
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

  getLeaveTypeIds(): number[] {
    return this.leave_type_ids ? this.leave_type_ids.split(',').map((v) => Number(v)) : [];
  }

  getStatuses(): LeaveStatus[] {
    if (!this.status) return [];
    return this.status
      .split(',')
      .map((v) => v.trim())
      .filter((v): v is LeaveStatus => (Object.values(LeaveStatus) as string[]).includes(v));
  }

  getBusinessUnitIds(): number[] {
    return this.business_unit_ids ? this.business_unit_ids.split(',').map((v) => Number(v)) : [];
  }

  getDepartmentIds(): number[] {
    return this.department_ids ? this.department_ids.split(',').map((v) => Number(v)) : [];
  }

  getLocationIds(): number[] {
    return this.location_ids ? this.location_ids.split(',').map((v) => Number(v)) : [];
  }
}

export class CompOffRequestRequestDTO extends IntersectionType(
  PaginationRequestDTO,
  CompOffRequestFiltersDTO,
) {}

export class CompOffRequestRowDTO {
  @ApiProperty() employee_number: string;
  @ApiProperty() employee_name: string;
  @ApiProperty() job_title: string;
  @ApiProperty() business_unit: string;
  @ApiProperty() department: string;
  @ApiProperty() sub_department: string;
  @ApiProperty() location: string;
  @ApiProperty() reporting_manager: string;
  @ApiProperty() from_date: string;
  @ApiProperty() from_session: string;
  @ApiProperty() to_date: string;
  @ApiProperty() to_session: string;
  @ApiProperty() total_duration: string;
  @ApiProperty() unit: string;
  @ApiProperty() leave_type: string;
  @ApiProperty() remarks: string;
  @ApiProperty() requested_on: string;
  @ApiProperty() requested_by: string;
  @ApiProperty() last_approval_remarks: string;
  @ApiProperty() last_approval_date: string;
  @ApiProperty() status: string;
}

export class CompOffRequestResponse {
  @ApiProperty({ type: [CompOffRequestRowDTO] }) list: CompOffRequestRowDTO[];
  @ApiProperty() total: number;
  @ApiProperty() page: number;
  @ApiProperty() limit: number;
  @ApiProperty() pages: number;
}

export class CompOffRequestResponseDTO extends PaginatedResponseDTO {
  @ApiProperty({ type: CompOffRequestResponse })
  declare response: CompOffRequestResponse;

  @ApiProperty({
    description: 'Team Employees Compensatory Off Requests',
    example: 'Record successfully found.',
  })
  declare message: string;
}
