/**
 * Internal contracts for helpdesk report definitions. Every report selects
 * from the `tk` CTE (one row per company ticket, filters already applied);
 * see helpdesk-report.query.ts.
 */
import type { HelpdeskReportFilterKey, HelpdeskReportType } from './helpdesk-report.dto';

/**
 * How a column value is normalised.
 * - text: string; `fallback` when empty
 * - date: YYYY-MM-DD in JSON, "17 Dec 2026" in files
 * - duration: SQL gives minutes; shown as "2 hours 37 minutes" ("-" when empty)
 * - number: number, null when empty; count: number, 0 when empty
 * - priority / status: bucket code mapped to its label
 * - csat: score 1-5 mapped to a response label
 */
export type HelpdeskColumnKind =
  'text' | 'date' | 'duration' | 'number' | 'count' | 'priority' | 'status' | 'csat';

export interface HelpdeskReportColumn {
  /** JSON key; also the SQL alias. */
  key: string;
  /** Column header (matches the Keka report headings). */
  label: string;
  kind: HelpdeskColumnKind;
  /** SQL expression over the `tk` CTE; date columns must give a timestamptz. */
  sql: string;
  fallback?: string;
  /**
   * JSON-only companion of another column (e.g. the raiser's job title shown
   * under the name): returned whenever that column is, never a column itself.
   */
  detailOf?: string;
}

export interface HelpdeskReportDefinition {
  type: HelpdeskReportType;
  title: string;
  description: string;
  /** Base file name (without date or extension). */
  filenameBase: string;
  /** Filters this report accepts; any other filter is rejected (400). */
  filters: readonly HelpdeskReportFilterKey[];
  /** Label of the date filter in the UI; null when there is none. */
  dateFilterLabel: string | null;
  /** Ticket timestamp (over `t`, the helpdesk_tickets row) the date filter applies to. */
  dateColumn?: string;
  columns: readonly HelpdeskReportColumn[];
  /** Extra conditions over `tk`. */
  where?: readonly string[];
  /** GROUP BY clause body over `tk`; set for summary reports. */
  groupBy?: string;
  /** ORDER BY clause body; must be deterministic for stable pagination. */
  orderBy: string;
  /** Download-only (Keka's archive export). */
  exportOnly?: boolean;
  /** Only tickets closed at least this many years ago (archive). */
  closedAtLeastYearsAgo?: number;
  /** Defaults to true. */
  schedulable?: boolean;
}

/** A parameterised SQL statement. */
export interface BuiltSqlQuery {
  sql: string;
  params: unknown[];
}

export interface BuiltHelpdeskReportQuery {
  rows: BuiltSqlQuery;
  count: BuiltSqlQuery;
}

/** Normalised filters after parsing the request; dates already resolved from presets. */
export interface ParsedHelpdeskReportFilters {
  from_date?: string;
  to_date?: string;
  statuses: string[];
  category_ids: string[];
  priorities: string[];
  closing_reason_ids: string[];
  search?: string;
}

export type HelpdeskReportRow = Record<string, string | number | null>;
