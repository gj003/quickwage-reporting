import { faker } from '@faker-js/faker';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  ArrayMaxSize,
  IsArray,
  IsEnum,
  IsIn,
  IsObject,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
} from 'class-validator';
import {
  PaginatedResponseDTO,
  PaginationRequestDTO,
  SuccessResponseDTO,
} from 'src/common/classes/pagination.dto';
import type { ReportFormat } from '../../report.types';

export enum ReportExportFormat {
  PDF = 'pdf',
  XLSX = 'xlsx',
  /** Delimited text upload file (PF Monthly Electronic Return). */
  TXT = 'txt',
}

export enum ReportExportJobStatus {
  QUEUED = 'QUEUED',
  PROCESSING = 'PROCESSING',
  COMPLETED = 'COMPLETED',
  FAILED = 'FAILED',
}

// ---------------------------------------------------------------------------
// Requests
// ---------------------------------------------------------------------------

/** Body of POST …/{type}/exports: file format, report filters and columns. */
export class CreateReportExportDTO {
  @ApiProperty({ enum: ReportExportFormat, example: ReportExportFormat.XLSX })
  @IsEnum(ReportExportFormat, { message: 'format must be one of: pdf, xlsx, txt' })
  format: ReportExportFormat;

  @ApiPropertyOptional({
    type: [String],
    description:
      'Column keys to include, in order (GET /reports/expenses/{type}/columns). Default: all.',
    example: ['employee_number', 'employee_name', 'claim_number', 'status', 'total_amount'],
  })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(100)
  @Matches(/^[a-z0-9_]+$/, { each: true, message: 'each column must be a column key' })
  columns?: string[];

  @ApiPropertyOptional({
    description:
      "Report filters, as accepted by the report's run endpoint; unknown filters are rejected.",
    example: { from_date: '2026-12-01', to_date: '2026-12-31', status: 'PAID' },
  })
  @IsOptional()
  @IsObject()
  filters?: Record<string, unknown>;
}

export class ReportExportJobListRequestDTO extends PaginationRequestDTO {
  @ApiPropertyOptional({ enum: ReportExportJobStatus, example: ReportExportJobStatus.COMPLETED })
  @IsOptional()
  @IsEnum(ReportExportJobStatus)
  status?: ReportExportJobStatus;

  @ApiPropertyOptional({ example: 'expense-claims' })
  @IsOptional()
  @IsString()
  @MaxLength(80)
  report_type?: string;

  @ApiPropertyOptional({ enum: ReportExportFormat, example: ReportExportFormat.PDF })
  @IsOptional()
  @IsIn(Object.values(ReportExportFormat))
  format?: ReportExportFormat;
}

// ---------------------------------------------------------------------------
// Responses
// ---------------------------------------------------------------------------

export class ReportExportJobDTO {
  @ApiProperty({ example: faker.string.uuid() }) report_export_job_id: string;
  @ApiProperty({ example: `EXPRPT_${faker.string.numeric(10)}` }) report_export_job_code: string;
  @ApiProperty({ example: 'EXPENSE' }) module: string;
  @ApiProperty({ example: 'expense-claims' })
  report_type: string;
  @ApiProperty({ example: 'Expense Claim' }) report_title: string;
  @ApiProperty({ enum: ReportExportFormat, example: ReportExportFormat.XLSX }) format: string;
  @ApiProperty({
    description: 'Validated filters the report was run with.',
    example: { from_date: '2026-12-01', to_date: '2026-12-31', status: 'PAID' },
  })
  filters: Record<string, unknown>;
  @ApiProperty({ enum: ReportExportJobStatus, example: ReportExportJobStatus.PROCESSING })
  status: string;
  @ApiProperty({ example: 4, nullable: true }) row_count: number | null;
  @ApiProperty({ example: 'expense-claims-2026-12-16.xlsx', nullable: true })
  file_name: string | null;
  @ApiProperty({ example: 6243, nullable: true }) file_size: number | null;
  @ApiProperty({ example: null, nullable: true }) error_message: string | null;
  @ApiProperty({ example: faker.date.recent().toISOString(), nullable: true })
  started_at: Date | null;
  @ApiProperty({ example: faker.date.recent().toISOString(), nullable: true })
  completed_at: Date | null;
  @ApiProperty({ example: faker.date.soon({ days: 7 }).toISOString(), nullable: true })
  expires_at: Date | null;
  @ApiProperty({ example: faker.date.recent().toISOString() }) created_at: Date;
  @ApiProperty({ example: true, description: 'True when the file can be downloaded now.' })
  download_ready: boolean;
  @ApiProperty({
    example: '/reports/expenses/exports/2f0c2b8e-62c1-4b3f-9a52-0a6d1b0c6c11/download',
    nullable: true,
    description: 'Relative API path to download the file (send the same bearer token).',
  })
  download_path: string | null;
  @ApiProperty({
    example: 'Your report is being generated. We will notify you when it is ready to download.',
  })
  message: string;
}

export class ReportExportJobResponseDTO extends SuccessResponseDTO {
  @ApiProperty({ type: ReportExportJobDTO }) declare response: ReportExportJobDTO;
  @ApiProperty({ example: 'Record successfully found.' }) declare message: string;
}

export class ReportExportJobCreatedResponseDTO extends SuccessResponseDTO {
  @ApiProperty({ example: 201 }) declare statusCode: number;
  @ApiProperty({ type: ReportExportJobDTO }) declare response: ReportExportJobDTO;
  @ApiProperty({
    example: 'Your report is being generated. We will notify you when it is ready to download.',
  })
  declare message: string;
}

export class ReportExportJobPage {
  @ApiProperty({ type: [ReportExportJobDTO] }) list: ReportExportJobDTO[];
  @ApiProperty({ example: 12 }) total: number;
  @ApiProperty({ example: 1 }) page: number;
  @ApiProperty({ example: 10 }) limit: number;
  @ApiProperty({ example: 2 }) pages: number;
}

export class ReportExportJobListResponseDTO extends PaginatedResponseDTO {
  @ApiProperty({ type: ReportExportJobPage }) declare response: ReportExportJobPage;
  @ApiProperty({ example: 'Record successfully found.' }) declare message: string;
}

export class ReportExportJobDeletedResponseDTO extends SuccessResponseDTO {
  @ApiProperty({ example: { report_export_job_id: faker.string.uuid(), deleted: true } })
  declare response: { report_export_job_id: string; deleted: boolean };
  @ApiProperty({ example: 'Report export deleted successfully.' }) declare message: string;
}

// ---------------------------------------------------------------------------
// Internal contracts
// ---------------------------------------------------------------------------

/** The authenticated user an export belongs to (company scope comes from the token). */
export type { ReportRequester as ReportExportRequester } from './report-platform.dto';

/** What a report family must provide to the generic export runner. */
export interface ReportExportRequest {
  module: string;
  report_type: string;
  report_title: string;
  filename_base: string;
  format: ReportFormat;
  filters: Record<string, unknown>;
  /** Column keys in file order. */
  columns: string[];
  /** Streams the report rows (labelled for files); called in the background. */
  rows: () => Promise<AsyncIterable<Record<string, unknown>>>;
}

export interface GeneratedReportFile {
  buffer: Buffer;
  row_count: number;
  file_name: string;
  mime_type: string;
}

export interface DownloadableReportFile {
  file_name: string;
  mime_type: string;
  content: Buffer;
}
