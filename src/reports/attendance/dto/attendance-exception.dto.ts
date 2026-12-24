import { ApiProperty, ApiPropertyOptional, IntersectionType } from '@nestjs/swagger';
import { IsEnum, IsOptional, IsString, Matches } from 'class-validator';
import { PaginatedResponseDTO, PaginationRequestDTO } from 'src/common/classes/pagination.dto';
import { AttendanceRequestType } from 'src/common/enum';
import { HierarchyFilter } from '../../leave/filters/hierarchy.filter';

const CSV_IDS = /^\d+(,\d+)*$/;

export class AttendanceExceptionFiltersDTO {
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
    enum: AttendanceRequestType,
    description: 'Filter by request type (ADJUSTMENT, WFH, ON_DUTY, REGULARISATION, PARTIAL_DAY).',
  })
  @IsOptional()
  @IsEnum(AttendanceRequestType)
  request_type?: AttendanceRequestType;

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

export class AttendanceExceptionRequestDTO extends IntersectionType(
  PaginationRequestDTO,
  AttendanceExceptionFiltersDTO,
) {}

export class AttendanceExceptionRowDTO {
  @ApiProperty() employee_name: string;
  @ApiProperty() job_title: string;
  @ApiProperty() location: string;
  @ApiProperty() reporting_manager: string;
  @ApiProperty() sub_department: string;
  @ApiProperty() department: string;
  @ApiProperty() cost_center: string;
  @ApiProperty() request_type: string;
  @ApiProperty() requested_on: string;
  @ApiProperty() user_ip_address: string;
  @ApiProperty() ip_address_ranges: string;
  @ApiProperty() error_message: string;
}

export class AttendanceExceptionResponse {
  @ApiProperty({ type: [AttendanceExceptionRowDTO] }) list: AttendanceExceptionRowDTO[];
  @ApiProperty() total: number;
  @ApiProperty() page: number;
  @ApiProperty() limit: number;
  @ApiProperty() pages: number;
}

export class AttendanceExceptionResponseDTO extends PaginatedResponseDTO {
  @ApiProperty({ type: AttendanceExceptionResponse })
  declare response: AttendanceExceptionResponse;

  @ApiProperty({
    description: 'Attendance Exception Logs Of Team Employees',
    example: 'Record successfully found.',
  })
  declare message: string;
}
