import { ApiProperty, ApiPropertyOptional, IntersectionType } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsEnum, IsInt, IsISO8601, IsOptional, IsString, Matches } from 'class-validator';
import { PaginatedResponseDTO, PaginationRequestDTO } from 'src/common/classes/pagination.dto';
import { LeaveStatus } from 'src/common/enum';
import { HierarchyFilter } from '../filters/hierarchy.filter';

const CSV_IDS = /^\d+(,\d+)*$/;
const CSV_STRINGS = /^[^,]+(,[^,]+)*$/;

export class HourlyLeaveRequestFiltersDTO {
  @ApiProperty({
    description: 'CompanyLeavePlanEntity id to scope the report to a single leave plan.',
    example: 1,
  })
  @Type(() => Number)
  @IsInt()
  company_leave_plan_id: number;

  @ApiPropertyOptional({
    description: 'Comma-separated company_leave_type_id values to filter by.',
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
  leave_status?: string;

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
    description: 'Comma-separated cost_center labels (job_details.cost_center) to filter by.',
    example: 'CC-01,CC-02',
  })
  @IsOptional()
  @IsString()
  @Matches(CSV_STRINGS, { message: 'cost_centers must be a comma-separated list of values' })
  cost_centers?: string;

  @ApiPropertyOptional({
    description: 'Lower bound (inclusive) of the leave request date. ISO date.',
    example: '2026-01-01',
  })
  @IsOptional()
  @IsISO8601()
  from_date?: string;

  @ApiPropertyOptional({
    description: 'Upper bound (inclusive) of the leave request date. ISO date.',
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

  getLeaveStatuses(): LeaveStatus[] {
    if (!this.leave_status) return [];
    return this.leave_status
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

  getCostCenters(): string[] {
    return this.cost_centers ? this.cost_centers.split(',').map((v) => v.trim()) : [];
  }
}

export class HourlyLeaveRequestRequestDTO extends IntersectionType(
  PaginationRequestDTO,
  HourlyLeaveRequestFiltersDTO,
) {}

export class HourlyLeaveRequestRowDTO {
  @ApiProperty() employee_number: string;
  @ApiProperty() employee_name: string;
  @ApiProperty() job_title: string;
  @ApiProperty() business_unit: string;
  @ApiProperty() department: string;
  @ApiProperty() sub_department: string;
  @ApiProperty() location: string;
  @ApiProperty() cost_center: string;
  @ApiProperty() reporting_manager: string;
  @ApiProperty() leave_type: string;
  @ApiProperty({ description: 'Specific day within the leave request (YYYY-MM-DD).' })
  date: string;
  @ApiProperty({ description: 'Total requested duration of the parent leave request, in hours.' })
  total_duration: string;
  @ApiProperty({ description: 'Hours of leave allocated to this day.' })
  leave_hours: string;
  @ApiProperty() requested_on: string;
  @ApiProperty() requested_by: string;
  @ApiProperty() status: string;
}

export class HourlyLeaveRequestResponse {
  @ApiProperty({ type: [HourlyLeaveRequestRowDTO] }) list: HourlyLeaveRequestRowDTO[];
  @ApiProperty() total: number;
  @ApiProperty() page: number;
  @ApiProperty() limit: number;
  @ApiProperty() pages: number;
}

export class HourlyLeaveRequestResponseDTO extends PaginatedResponseDTO {
  @ApiProperty({ type: HourlyLeaveRequestResponse })
  declare response: HourlyLeaveRequestResponse;

  @ApiProperty({
    description: 'Team Hourly Leave Detailed Requests',
    example: 'Record successfully found.',
  })
  declare message: string;
}
