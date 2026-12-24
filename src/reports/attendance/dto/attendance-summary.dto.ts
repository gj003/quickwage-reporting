import { ApiProperty, ApiPropertyOptional, IntersectionType } from '@nestjs/swagger';
import { IsEnum, IsOptional, IsString, Matches } from 'class-validator';
import {
  PaginatedResponseDTO,
  PaginationWithDateRangeDTO,
} from 'src/common/classes/pagination.dto';
import { HierarchyFilter } from '../../leave/filters/hierarchy.filter';

const CSV_IDS = /^\d+(,\d+)*$/;

export class AttendanceSummaryFiltersDTO {
  @ApiPropertyOptional({ description: 'Comma-separated DepartmentEntity ids.', example: '1,2,5' })
  @IsOptional()
  @IsString()
  @Matches(CSV_IDS, { message: 'departmentIds must be a comma-separated list of integers' })
  departmentIds?: string;

  @ApiPropertyOptional({ description: 'Comma-separated HRMS_AddressEntity ids.', example: '3,4' })
  @IsOptional()
  @IsString()
  @Matches(CSV_IDS, { message: 'locationIds must be a comma-separated list of integers' })
  locationIds?: string;

  @ApiPropertyOptional({ description: 'Comma-separated BusinessUnit ids.', example: '1,2' })
  @IsOptional()
  @IsString()
  @Matches(CSV_IDS, { message: 'businessUnitIds must be a comma-separated list of integers' })
  businessUnitIds?: string;

  @ApiPropertyOptional({ description: 'Free-text search over name, emp_id or email.' })
  @IsOptional()
  @IsString()
  search?: string;

  @ApiPropertyOptional({ enum: HierarchyFilter })
  @IsOptional()
  @IsEnum(HierarchyFilter)
  hierarchy?: HierarchyFilter;

  getDepartmentIds(): number[] {
    return this.departmentIds ? this.departmentIds.split(',').map((v) => Number(v)) : [];
  }
  getLocationIds(): number[] {
    return this.locationIds ? this.locationIds.split(',').map((v) => Number(v)) : [];
  }
  getBusinessUnitIds(): number[] {
    return this.businessUnitIds ? this.businessUnitIds.split(',').map((v) => Number(v)) : [];
  }
}

export class AttendanceSummaryRequestDTO extends IntersectionType(
  PaginationWithDateRangeDTO,
  AttendanceSummaryFiltersDTO,
) {}

export class AttendanceSummaryRowDTO {
  @ApiProperty() employee_number: string;
  @ApiProperty() employee_name: string;
  @ApiProperty() job_title: string;
  @ApiProperty() business_unit: string;
  @ApiProperty() department: string;
  @ApiProperty() sub_department: string;
  @ApiProperty() location: string;
  @ApiProperty() cost_center: string;
  @ApiProperty() reporting_manager: string;
  @ApiProperty() days_present: number;
  @ApiProperty() days_absent: number;
  @ApiProperty() break_duration: number;
  @ApiProperty() paid_leave_taken: number;
  @ApiProperty() unpaid_leave_taken: number;
  @ApiProperty() penalized_paid_leaves: number;
  @ApiProperty() penalized_unpaid_leaves: number;
  @ApiProperty() weekly_offs: number;
  @ApiProperty() holidays: number;
  @ApiProperty() worked_during_week_offs_or_holidays: number;
}

export class AttendanceSummaryResponse {
  @ApiProperty({ type: [AttendanceSummaryRowDTO] }) list: AttendanceSummaryRowDTO[];
  @ApiProperty() total: number;
  @ApiProperty() page: number;
  @ApiProperty() limit: number;
  @ApiProperty() pages: number;
}

export class AttendanceSummaryResponseDTO extends PaginatedResponseDTO {
  @ApiProperty({ type: AttendanceSummaryResponse })
  declare response: AttendanceSummaryResponse;

  @ApiProperty({
    description: 'Attendance Summary For Team Employees',
    example: 'Record successfully found.',
  })
  declare message: string;
}
