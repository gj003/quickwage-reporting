import { ApiProperty, ApiPropertyOptional, IntersectionType } from '@nestjs/swagger';
import { IsEnum, IsOptional, IsString, Matches } from 'class-validator';
import { PaginatedResponseDTO, PaginationRequestDTO } from 'src/common/classes/pagination.dto';
import { HierarchyFilter } from '../filters/hierarchy.filter';

const CSV_IDS = /^\d+(,\d+)*$/;

export class LeaveReportFiltersDTO {
  @ApiPropertyOptional({
    description: 'Comma-separated DepartmentEntity ids to filter by (e.g. "1,2,5").',
    example: '1,2,5',
  })
  @IsOptional()
  @IsString()
  @Matches(CSV_IDS, { message: 'departmentIds must be a comma-separated list of integers' })
  departmentIds?: string;

  @ApiPropertyOptional({
    description: 'Comma-separated HRMS_AddressEntity ids (work locations) to filter by.',
    example: '3,4',
  })
  @IsOptional()
  @IsString()
  @Matches(CSV_IDS, { message: 'locationIds must be a comma-separated list of integers' })
  locationIds?: string;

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

  getDepartmentIds(): number[] {
    return this.departmentIds ? this.departmentIds.split(',').map((v) => Number(v)) : [];
  }

  getLocationIds(): number[] {
    return this.locationIds ? this.locationIds.split(',').map((v) => Number(v)) : [];
  }
}

export class LeaveReportRequestDTO extends IntersectionType(
  PaginationRequestDTO,
  LeaveReportFiltersDTO,
) {
  // IntersectionType copies validation/Swagger metadata, not instance methods.
  // Keep the filter helpers on the concrete request DTO used by ValidationPipe.
  getDepartmentIds(): number[] {
    return this.departmentIds ? this.departmentIds.split(',').map((value) => Number(value)) : [];
  }

  getLocationIds(): number[] {
    return this.locationIds ? this.locationIds.split(',').map((value) => Number(value)) : [];
  }
}

export class LeaveReportRowDTO {
  @ApiProperty() employee_name: string;
  @ApiProperty() rejected_by: string;
  @ApiProperty() job_title: string;
  @ApiProperty() department: string;
  @ApiProperty() sub_department: string;
  @ApiProperty() location: string;
  @ApiProperty() reporting_manager: string;
  @ApiProperty() leave_type: string;
  @ApiProperty() request_date: string;
  @ApiProperty() error_message: string;
}

export class LeaveReportResponse {
  @ApiProperty({ type: [LeaveReportRowDTO] }) list: LeaveReportRowDTO[];
  @ApiProperty() total: number;
  @ApiProperty() page: number;
  @ApiProperty() limit: number;
  @ApiProperty() pages: number;
}

export class LeaveReportResponseDTO extends PaginatedResponseDTO {
  @ApiProperty({
    type: LeaveReportResponse,
  })
  declare response: LeaveReportResponse;

  @ApiProperty({
    description: 'Leave Exception Logs Of Team Employees',
    example: 'Record successfully found.',
  })
  declare message: string;
}
