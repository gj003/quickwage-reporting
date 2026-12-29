/**
 * Contracts every report module implements to get columns, downloads, saved
 * views and schedules from the shared reporting platform.
 */
import { ApiProperty } from '@nestjs/swagger';
import { SuccessResponseDTO } from 'src/common/classes/pagination.dto';
import type { RequiredPermission } from 'src/auth/auth.decorators';
import type { UserEntity } from 'src/database/entities/user.entity';
import type { ReportFormat } from '../../report.types';
import type { ReportExportRequest } from './report-export-job.dto';

/**
 * Who a report runs for. Company and user always come from the verified
 * token (or, for schedules, the schedule owner). `user` carries the loaded
 * roles when a provider scopes rows by role (e.g. employee reports).
 */
export interface ReportRequester {
  company_id: string;
  user_id: string;
  user?: UserEntity;
  /** The file goes out by email, to people who may have less access than the requester. */
  is_emailed?: boolean;
}

/** A report a module offers. */
export interface ReportTypeInfo {
  type: string;
  title: string;
  description: string;
  /** False for export-only reports that cannot be scheduled (default true). */
  schedulable?: boolean;
  /** Download/schedule formats the report offers (default: all). */
  formats?: ReportFormat[];
}

/** A column a report can show; `key` is used by views, exports and schedules. */
export interface ReportColumnInfo {
  key: string;
  label: string;
  kind: string;
  /** False for columns shown only once picked in Customise Columns (default true). */
  default_visible?: boolean;
}

/** Validated filters (as stored on views/schedules/exports) and chosen column keys. */
export interface ReportSelection {
  filters: Record<string, unknown>;
  columns: string[];
}

/** Implemented once per report module (expense, leave, employee, ...). */
export interface ReportProvider {
  /** Stored on exports, views and schedules, e.g. EXPENSE. */
  readonly module: string;
  /** Route prefix of the module, e.g. reports/expenses. */
  readonly basePath: string;
  /** Required for every report of the module; undefined = any signed-in user. */
  readonly permission?: RequiredPermission;

  reports(): ReportTypeInfo[];
  /**
   * Optional: looks a report up for the requester, when a module also has reports that
   * reports() can't list (e.g. ones users build). Throws NotFound when they may not open it.
   */
  reportFor?(type: string, requester: ReportRequester): Promise<ReportTypeInfo>;
  /** Columns in default order. Throws NotFound for an unknown type. */
  columns(type: string): ReportColumnInfo[];
  /**
   * Optional: every column for the requester's company, when a module adds
   * company-specific columns (e.g. salary components). Used by GET …/{type}/columns.
   */
  companyColumns?(type: string, requester: ReportRequester): Promise<ReportColumnInfo[]>;
  /** Validates filters (rejecting unknown ones) and column keys. */
  validateSelection(
    type: string,
    filters: Record<string, unknown>,
    columns?: readonly string[],
    requester?: ReportRequester,
  ): Promise<ReportSelection>;
  /** Everything the export runner needs; rows are labelled, in column order. */
  exportRequest(
    type: string,
    requester: ReportRequester,
    format: ReportFormat,
    filters: Record<string, unknown>,
    columns?: readonly string[],
  ): Promise<ReportExportRequest>;
}

// ---------------------------------------------------------------------------
// Columns response
// ---------------------------------------------------------------------------

export class ReportColumnDTO {
  @ApiProperty({ example: 'claim_number', description: 'Key used in rows, views and schedules.' })
  key: string;
  @ApiProperty({ example: 'Claim Number', description: 'Column heading.' }) label: string;
  @ApiProperty({ example: 'text', description: 'text, date, money, number, status, ...' })
  kind: string;
  @ApiProperty({ example: 1, description: 'Default position (1-based).' }) position: number;
  @ApiProperty({ example: true, description: 'Shown when no column selection is saved.' })
  default_visible: boolean;
}

export class ReportColumnsDTO {
  @ApiProperty({ example: 'EXPENSE' }) module: string;
  @ApiProperty({ example: 'expense-claims' }) type: string;
  @ApiProperty({ example: 'Expense Claim Report' }) title: string;
  @ApiProperty({
    type: [ReportColumnDTO],
    example: [
      {
        key: 'employee_number',
        label: 'Employee Number',
        kind: 'text',
        position: 1,
        default_visible: true,
      },
      {
        key: 'total_amount',
        label: 'Total Amount',
        kind: 'money',
        position: 11,
        default_visible: true,
      },
    ],
  })
  columns: ReportColumnDTO[];
}

export class ReportColumnsResponseDTO extends SuccessResponseDTO {
  @ApiProperty({ type: ReportColumnsDTO }) declare response: ReportColumnsDTO;
  @ApiProperty({ example: 'Record successfully found.' }) declare message: string;
}
