import { ApiProperty, ApiPropertyOptional, IntersectionType } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsEnum, IsInt, IsISO8601, IsOptional, IsString, Matches } from 'class-validator';
import { PaginatedResponseDTO, PaginationRequestDTO } from 'src/common/classes/pagination.dto';
import { HierarchyFilter } from '../filters/hierarchy.filter';

const CSV_IDS = /^\d+(,\d+)*$/;

export class LeaveBalanceFiltersDTO {
  @ApiProperty({
    description: 'CompanyLeavePlanEntity id to scope the report to a single leave plan.',
    example: 1,
  })
  @Type(() => Number)
  @IsInt()
  company_leave_plan_id: number;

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
    description: 'Lower bound (inclusive) of the leave cycle period. ISO date.',
    example: '2026-01-01',
  })
  @IsOptional()
  @IsISO8601()
  from_date?: string;

  @ApiPropertyOptional({
    description: 'Upper bound (inclusive) of the leave cycle period. ISO date.',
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

}

const parseCsvIds = (v?: string): number[] => (v ? v.split(',').map(Number) : []);

export const getBusinessUnitIds = (dto: LeaveBalanceFiltersDTO): number[] =>
  parseCsvIds(dto.business_unit_ids);

export const getDepartmentIds = (dto: LeaveBalanceFiltersDTO): number[] =>
  parseCsvIds(dto.department_ids);

export const getLocationIds = (dto: LeaveBalanceFiltersDTO): number[] =>
  parseCsvIds(dto.location_ids);

export class LeaveBalanceRequestDTO extends IntersectionType(
  PaginationRequestDTO,
  LeaveBalanceFiltersDTO,
) {}

export class LeaveBalanceLeaveTypeDTO {
  @ApiProperty() leave_type_name: string;
  @ApiProperty() available_days: string;
  @ApiProperty() used_days: string;
  @ApiProperty() pending_days: string;
  @ApiProperty({ description: 'Unit the balance is calculated in (DAYS or HOURS).' })
  unit: string;
}

export class LeaveBalanceRowDTO {
  @ApiProperty() employee_number: string;
  @ApiProperty() employee_name: string;
  @ApiProperty() job_title: string;
  @ApiProperty() business_unit: string;
  @ApiProperty() department: string;
  @ApiProperty() sub_department: string;
  @ApiProperty() location: string;
  @ApiProperty() reporting_manager: string;
  @ApiProperty({ type: [LeaveBalanceLeaveTypeDTO] })
  leave_types: LeaveBalanceLeaveTypeDTO[];
}

export class LeaveBalanceResponse {
  @ApiProperty({ type: [LeaveBalanceRowDTO] }) list: LeaveBalanceRowDTO[];
  @ApiProperty() total: number;
  @ApiProperty() page: number;
  @ApiProperty() limit: number;
  @ApiProperty() pages: number;
}

export class LeaveBalanceResponseDTO extends PaginatedResponseDTO {
  @ApiProperty({ type: LeaveBalanceResponse })
  declare response: LeaveBalanceResponse;

  @ApiProperty({
    description: 'Team Employees Leave Balance',
    example: 'Record successfully found.',
  })
  declare message: string;
}
