/**
 * Internal contracts for expense report definitions. A definition describes
 * one report: its source SQL, columns, filters and how rows are shaped for
 * JSON and for files. Kept in a DTO file per the repository rules.
 */
import type { ExpenseReportFilterKey, ExpenseReportType } from './expense-report.dto';

/**
 * How a column value is normalised.
 * - text: string; `fallback` when empty
 * - date: YYYY-MM-DD string or null
 * - money: number, formatted with the row currency in files
 * - number: number or null
 * - status / payment_mode: code mapped to a display label
 */
export type ExpenseColumnKind = 'text' | 'date' | 'money' | 'number' | 'status' | 'payment_mode';

export interface ExpenseReportColumn {
  /** JSON key; also the SQL alias. */
  key: string;
  /** Column header in downloaded files (matches the Keka report headings). */
  label: string;
  kind: ExpenseColumnKind;
  /** SQL expression selected as `key`. Omit for custom-field-only columns. */
  sql?: string;
  /**
   * Normalised custom-field names (lowercase, `_` separated) checked in order;
   * the first non-empty value wins over `sql`.
   */
  customFields?: readonly string[];
  /** Aggregate expression (SUM/COUNT); excluded from GROUP BY. */
  aggregate?: boolean;
  /** Text shown when the value is empty. Defaults to ''. */
  fallback?: string;
  /** Omitted from downloaded files (e.g. currency, already shown with amounts); kept in JSON. */
  fileHidden?: boolean;
  /**
   * The SQL value is a timestamptz; for `date` columns it is converted to the
   * report time zone before taking the calendar date.
   */
  timestamp?: boolean;
}

/** Report-specific SQL pieces, given `$1` = company id. */
export interface ExpenseReportSource {
  /** FROM ... JOIN ... clause; must join `u`, `ui`, `j`, `bu`, `d`, `loc`. */
  from: string;
  /** Mandatory WHERE conditions (tenancy, soft delete, report scope). */
  where: string[];
  /** SQL expression the date-range filter applies to. */
  dateColumn: string;
  /** True when `dateColumn` is a timestamptz (compared in the report time zone). */
  dateColumnIsTimestamp?: boolean;
  /** SQL expression holding the status code, for the status filter. */
  statusColumn?: string;
  /** Status code(s) each public status filter value maps to. */
  statusCodes?: Partial<Record<string, readonly string[]>>;
  /** SQL expression holding the payment mode, for the payment_mode filter. */
  paymentModeColumn?: string;
  currencyColumn?: string;
  projectColumn?: string;
  costCenterColumn?: string;
  /** Extra text columns matched by `search`, besides employee number/name/email. */
  searchColumns?: readonly string[];
  /** ORDER BY clause body; must be deterministic for stable pagination. */
  orderBy: string;
}

export interface ExpenseReportDefinition {
  type: ExpenseReportType;
  title: string;
  description: string;
  /** Base file name (without date or extension). */
  filenameBase: string;
  /** Filters this report accepts; any other filter is rejected (400). */
  filters: readonly ExpenseReportFilterKey[];
  /** Label of the date filter in the UI, e.g. "Submitted On". */
  dateFilterLabel: string;
  columns: readonly ExpenseReportColumn[];
  source: ExpenseReportSource;
  /** True for summary reports that aggregate rows (GROUP BY). */
  grouped?: boolean;
}

/** A parameterised SQL statement. */
export interface BuiltSqlQuery {
  sql: string;
  params: unknown[];
}

/** Paginated rows query plus its matching count query. */
export interface BuiltExpenseReportQuery {
  rows: BuiltSqlQuery;
  count: BuiltSqlQuery;
}

/** Normalised filters after parsing the CSV request parameters. */
export interface ParsedExpenseReportFilters {
  from_date?: string;
  to_date?: string;
  statuses: string[];
  payment_modes: string[];
  currencies: string[];
  project_ids: string[];
  cost_center_ids: string[];
  business_unit_ids: number[];
  department_ids: number[];
  location_ids: number[];
  legal_entity_ids: string[];
  search?: string;
}

/** A shaped report row, keyed by column key (JSON) or label (files). */
export type ExpenseReportRow = Record<string, string | number | null>;
