import { ApiProperty, ApiPropertyOptional, IntersectionType } from '@nestjs/swagger';
import { IsEnum, IsOptional, IsString, Matches } from 'class-validator';
import {
  PaginatedResponseDTO,
  PaginationWithDateRangeDTO,
} from 'src/common/classes/pagination.dto';
import { HierarchyFilter } from '../../../leave/filters/hierarchy.filter';

const CSV_IDS = /^\d+(,\d+)*$/;

export class AvgWorkHoursFiltersDTO {
  @ApiPropertyOptional({ description: 'Comma-separated BusinessUnit ids.', example: '1,2' })
  @IsOptional()
  @IsString()
  @Matches(CSV_IDS, { message: 'businessUnitIds must be a comma-separated list of integers' })
  businessUnitIds?: string;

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

  @ApiPropertyOptional({ description: 'Comma-separated CostCenter ids.', example: '7,9' })
  @IsOptional()
  @IsString()
  @Matches(CSV_IDS, { message: 'costCenterIds must be a comma-separated list of integers' })
  costCenterIds?: string;

  @ApiPropertyOptional({ description: 'Free-text search over name, emp_id or email.' })
  @IsOptional()
  @IsString()
  search?: string;

  @ApiPropertyOptional({ enum: HierarchyFilter })
  @IsOptional()
  @IsEnum(HierarchyFilter)
  hierarchy?: HierarchyFilter;

  getBusinessUnitIds(): number[] {
    return this.businessUnitIds ? this.businessUnitIds.split(',').map((v) => Number(v)) : [];
  }
  getDepartmentIds(): number[] {
    return this.departmentIds ? this.departmentIds.split(',').map((v) => Number(v)) : [];
  }
  getLocationIds(): number[] {
    return this.locationIds ? this.locationIds.split(',').map((v) => Number(v)) : [];
  }
  getCostCenterIds(): number[] {
    return this.costCenterIds ? this.costCenterIds.split(',').map((v) => Number(v)) : [];
  }
}

export class AvgWorkHoursRequestDTO extends IntersectionType(
  PaginationWithDateRangeDTO,
  AvgWorkHoursFiltersDTO,
) {}

export class AvgWorkHoursRowDTO {
  @ApiProperty() employee_number: string;
  @ApiProperty() employee_name: string;
  @ApiProperty() job_title: string;
  @ApiProperty() business_unit: string;
  @ApiProperty() department: string;
  @ApiProperty() sub_department: string;
  @ApiProperty() location: string;
  @ApiProperty() cost_center: string;
  @ApiProperty() reporting_manager: string;
  @ApiProperty({ description: 'Average effective hours (seconds) per working day in window' })
  avg_effective_hours: number;
  @ApiProperty({ description: 'Average total/gross hours (seconds) per working day in window' })
  avg_total_hours: number;
  @ApiProperty() no_of_working_days: number;
}

export class AvgWorkHoursResponse {
  @ApiProperty({ type: [AvgWorkHoursRowDTO] }) list: AvgWorkHoursRowDTO[];
  @ApiProperty() total: number;
  @ApiProperty() page: number;
  @ApiProperty() limit: number;
  @ApiProperty() pages: number;
}

export class AvgWorkHoursResponseDTO extends PaginatedResponseDTO {
  @ApiProperty({ type: AvgWorkHoursResponse })
  declare response: AvgWorkHoursResponse;

  @ApiProperty({
    description: 'Average Work Hours Of Team Employees',
    example: 'Record successfully found.',
  })
  declare message: string;
}
