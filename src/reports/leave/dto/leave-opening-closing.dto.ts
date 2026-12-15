import { ApiProperty, ApiPropertyOptional, IntersectionType } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsEnum, IsInt, IsISO8601, IsOptional, IsString, Matches } from 'class-validator';
import { PaginatedResponseDTO, PaginationRequestDTO } from 'src/common/classes/pagination.dto';
import { HierarchyFilter } from '../filters/hierarchy.filter';

const CSV_IDS = /^\d+(,\d+)*$/;

export class LeaveOpeningClosingFiltersDTO {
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
    description:
      'Start date (inclusive) of the reporting window. Opening balance is taken as the balance at this date.',
    example: '2026-01-01',
  })
  @IsOptional()
  @IsISO8601()
  start_date?: string;

  @ApiPropertyOptional({
    description:
      'End date (inclusive) of the reporting window. Closing balance is taken as the balance at this date.',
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

export class LeaveOpeningClosingRequestDTO extends IntersectionType(
  PaginationRequestDTO,
  LeaveOpeningClosingFiltersDTO,
) {}

export class LeaveOpeningClosingLeaveTypeDTO {
  @ApiProperty() name: string;
  @ApiProperty({
    description:
      'Balance at the start of the window (balance_before of the first ledger entry in range, or balance_after of the most recent ledger entry before the window).',
  })
  opening_balance: string;
  @ApiProperty({ description: 'Sum of ACCRUED ledger entries in the window.' })
  accrued: string;
  @ApiProperty({ description: 'Sum of CREDIT ledger entries in the window.' })
  credit: string;
  @ApiProperty({ description: 'Sum of USED ledger entries in the window (absolute value).' })
  consumed: string;
  @ApiProperty({
    description:
      'Balance at the end of the window (balance_after of the last ledger entry in range, or opening_balance if there is none).',
  })
  closing_balance: string;
  @ApiProperty({ description: 'Unit the leave type is calculated in: DAYS, HOURS or MONTHLY.' })
  unit: string;
}

export class LeaveOpeningClosingRowDTO {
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
      'Total consumed across all leave types in the window (absolute value). Hours-based types are summed separately into the per-type rows.',
  })
  days_consumed: string;
  @ApiProperty({ type: [LeaveOpeningClosingLeaveTypeDTO] })
  leave_types: LeaveOpeningClosingLeaveTypeDTO[];
}

export class LeaveOpeningClosingResponse {
  @ApiProperty({ type: [LeaveOpeningClosingRowDTO] }) list: LeaveOpeningClosingRowDTO[];
  @ApiProperty() total: number;
  @ApiProperty() page: number;
  @ApiProperty() limit: number;
  @ApiProperty() pages: number;
}

export class LeaveOpeningClosingResponseDTO extends PaginatedResponseDTO {
  @ApiProperty({ type: LeaveOpeningClosingResponse })
  declare response: LeaveOpeningClosingResponse;

  @ApiProperty({
    description: 'Opening and Closing Leave Balances Of Team Employees',
    example: 'Record successfully found.',
  })
  declare message: string;
}
