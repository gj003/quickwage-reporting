import { ApiProperty, ApiPropertyOptional, IntersectionType } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsEnum, IsInt, IsISO8601, IsOptional, IsString, Matches } from 'class-validator';
import { PaginatedResponseDTO, PaginationRequestDTO } from 'src/common/classes/pagination.dto';
import { HierarchyFilter } from '../filters/hierarchy.filter';

const CSV_IDS = /^\d+(,\d+)*$/;

export class TeamLeaveBalancesFiltersDTO {
  @ApiProperty({
    description: 'CompanyLeavePlanEntity id to scope the report to a single leave plan.',
    example: 1,
  })
  @Type(() => Number)
  @IsInt()
  company_leave_plan_id: number;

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
    description: 'Start date (inclusive) of the window for accrued and consumed totals.',
    example: '2026-01-01',
  })
  @IsOptional()
  @IsISO8601()
  start_date?: string;

  @ApiPropertyOptional({
    description: 'End date (inclusive) of the window for accrued and consumed totals.',
    example: '2026-12-31',
  })
  @IsOptional()
  @IsISO8601()
  end_date?: string;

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

  getDepartmentIds(): number[] {
    return this.department_ids ? this.department_ids.split(',').map((v) => Number(v)) : [];
  }

  getLocationIds(): number[] {
    return this.location_ids ? this.location_ids.split(',').map((v) => Number(v)) : [];
  }
}

export class TeamLeaveBalancesRequestDTO extends IntersectionType(
  PaginationRequestDTO,
  TeamLeaveBalancesFiltersDTO,
) {}

export class TeamLeaveBalancesLeaveTypeDTO {
  @ApiProperty() name: string;
  @ApiProperty({ description: 'Sum of ACCRUED ledger entries in the window.' })
  accrued: string;
  @ApiProperty({
    description: 'Current available balance from employee_leave_balances.available_days.',
  })
  balance: string;
  @ApiProperty({ description: 'Sum of USED ledger entries in the window (absolute value).' })
  consumed: string;
  @ApiProperty({
    description: 'Annual quota configured on the leave plan leave type (yearly_quota).',
  })
  annual_quota: string;
  @ApiProperty({ description: 'Unit the leave type is calculated in: DAYS, HOURS or MONTHLY.' })
  unit: string;
}

export class TeamLeaveBalancesRowDTO {
  @ApiProperty() employee_number: string;
  @ApiProperty() employee_name: string;
  @ApiProperty() job_title: string;
  @ApiProperty() business_unit: string;
  @ApiProperty() department: string;
  @ApiProperty() sub_department: string;
  @ApiProperty() location: string;
  @ApiProperty() reporting_manager: string;
  @ApiProperty({
    description: 'Total consumed across all leave types in the window (absolute value).',
  })
  days_consumed: string;
  @ApiProperty({ type: [TeamLeaveBalancesLeaveTypeDTO] })
  leave_types: TeamLeaveBalancesLeaveTypeDTO[];
}

export class TeamLeaveBalancesResponse {
  @ApiProperty({ type: [TeamLeaveBalancesRowDTO] }) list: TeamLeaveBalancesRowDTO[];
  @ApiProperty() total: number;
  @ApiProperty() page: number;
  @ApiProperty() limit: number;
  @ApiProperty() pages: number;
}

export class TeamLeaveBalancesResponseDTO extends PaginatedResponseDTO {
  @ApiProperty({ type: TeamLeaveBalancesResponse })
  declare response: TeamLeaveBalancesResponse;

  @ApiProperty({
    description: 'Team Leave Balances',
    example: 'Record successfully found.',
  })
  declare message: string;
}
