import { faker } from '@faker-js/faker';
import { ApiProperty, ApiPropertyOptional, OmitType, PartialType } from '@nestjs/swagger';
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsOptional,
  IsString,
  Length,
  IsObject,
  Matches,
  MaxLength,
} from 'class-validator';
import {
  PaginatedResponseDTO,
  PaginationRequestDTO,
  SuccessResponseDTO,
} from 'src/common/classes/pagination.dto';

const VIEW_FILTERS_EXAMPLE = {
  from_date: '2026-12-01',
  to_date: '2026-12-31',
  status: 'PAID,APPROVED',
  department_ids: '3',
};
const VIEW_COLUMNS_EXAMPLE = ['employee_number', 'employee_name', 'claim_number', 'total_amount'];

// ---------------------------------------------------------------------------
// Requests
// ---------------------------------------------------------------------------

/** "Save As New": a named view of a report for the current user. */
export class CreateReportSavedViewDTO {
  @ApiProperty({
    example: 'expense-claims',
    description: 'Report type of this module (see GET …/schedules/options or the module catalog).',
  })
  @IsString()
  @Length(1, 80)
  report_type: string;

  @ApiProperty({ example: 'Test Travel desk report', minLength: 1, maxLength: 100 })
  @IsString()
  @Length(1, 100)
  @Matches(/\S/, { message: 'name must not be blank' })
  name: string;

  @ApiPropertyOptional({
    description:
      "Report filters, as accepted by the report's run endpoint; unknown filters are rejected.",
    example: VIEW_FILTERS_EXAMPLE,
  })
  @IsOptional()
  @IsObject()
  filters?: Record<string, unknown>;

  @ApiPropertyOptional({
    type: [String],
    description: 'Visible column keys in display order (Customise Columns). Empty = all.',
    example: VIEW_COLUMNS_EXAMPLE,
  })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(100)
  @Matches(/^[a-z0-9_]+$/, { each: true, message: 'each column must be a column key' })
  columns?: string[];

  @ApiPropertyOptional({ example: false, description: 'The "Show Column Filters" toggle.' })
  @IsOptional()
  @IsBoolean()
  show_column_filters?: boolean;

  @ApiPropertyOptional({
    example: true,
    description:
      'Open this view by default; clears the default flag on the user’s other views of the report.',
  })
  @IsOptional()
  @IsBoolean()
  is_default?: boolean;
}

/** "Save" (overwrite) or "Rename": any subset of the view's fields. */
export class UpdateReportSavedViewDTO extends PartialType(
  OmitType(CreateReportSavedViewDTO, ['report_type'] as const),
) {}

export class ReportSavedViewListRequestDTO extends PaginationRequestDTO {
  @ApiPropertyOptional({ example: 'expense-claims' })
  @IsOptional()
  @IsString()
  @MaxLength(80)
  report_type?: string;
}

// ---------------------------------------------------------------------------
// Responses
// ---------------------------------------------------------------------------

export class ReportSavedViewDTO {
  @ApiProperty({ example: faker.string.uuid() }) report_saved_view_id: string;
  @ApiProperty({ example: `RPTVIEW_${faker.string.numeric(10)}` }) report_saved_view_code: string;
  @ApiProperty({ example: 'expense-claims' })
  report_type: string;
  @ApiProperty({ example: 'Test Travel desk report' }) name: string;
  @ApiProperty({ example: VIEW_FILTERS_EXAMPLE }) filters: Record<string, unknown>;
  @ApiProperty({ type: [String], example: VIEW_COLUMNS_EXAMPLE }) columns: string[];
  @ApiProperty({ example: false }) show_column_filters: boolean;
  @ApiProperty({ example: true }) is_default: boolean;
  @ApiProperty({ example: faker.date.recent().toISOString() }) created_at: Date;
  @ApiProperty({ example: faker.date.recent().toISOString() }) updated_at: Date;
}

export class ReportSavedViewResponseDTO extends SuccessResponseDTO {
  @ApiProperty({ type: ReportSavedViewDTO }) declare response: ReportSavedViewDTO;
  @ApiProperty({ example: 'Report view saved successfully.' }) declare message: string;
}

export class ReportSavedViewCreatedResponseDTO extends ReportSavedViewResponseDTO {
  @ApiProperty({ example: 201 }) declare statusCode: number;
}

export class ReportSavedViewPage {
  @ApiProperty({ type: [ReportSavedViewDTO] }) list: ReportSavedViewDTO[];
  @ApiProperty({ example: 2 }) total: number;
  @ApiProperty({ example: 1 }) page: number;
  @ApiProperty({ example: 10 }) limit: number;
  @ApiProperty({ example: 1 }) pages: number;
}

export class ReportSavedViewListResponseDTO extends PaginatedResponseDTO {
  @ApiProperty({ type: ReportSavedViewPage }) declare response: ReportSavedViewPage;
  @ApiProperty({ example: 'Record successfully found.' }) declare message: string;
}

export class ReportSavedViewDeletedResponseDTO extends SuccessResponseDTO {
  @ApiProperty({ example: { report_saved_view_id: faker.string.uuid(), deleted: true } })
  declare response: { report_saved_view_id: string; deleted: boolean };
  @ApiProperty({ example: 'Report view deleted successfully.' }) declare message: string;
}
