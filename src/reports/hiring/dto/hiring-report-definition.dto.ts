/**
 * Internal contracts for hiring insight definitions. Every insight selects
 * from the `r` CTE, built by the definition's `source` (one row per
 * candidate, job, event, ... with the filters already applied); see
 * hiring-report.query.ts.
 */
import type {
  HiringChartKind,
  HiringFilterKey,
  HiringInsightSection,
  HiringInsightType,
  HiringValueFormat,
} from './hiring-report.dto';

/**
 * How a column value is normalised.
 * - text: string; `fallback` when empty
 * - date: YYYY-MM-DD in JSON, "17 Dec 2026" in files (SQL gives a timestamptz or date)
 * - count: integer, 0 when empty
 * - number: number, null when empty
 * - percent: number rounded to 2 decimals, 0 when empty; "5.9%" in files
 * - days: number rounded to 1 decimal, null when empty
 */
export type HiringColumnKind = 'text' | 'date' | 'count' | 'number' | 'percent' | 'days';

export interface HiringColumn {
  /** JSON key; also the SQL alias. */
  key: string;
  /** Column heading. */
  label: string;
  kind: HiringColumnKind;
  /** SQL expression over the `r` CTE (aggregate when the query is grouped). */
  sql: string;
  fallback?: string;
  /** Date column whose SQL is a plain `date` (not converted to the report time zone). */
  dateOnly?: boolean;
}

/** One query over `r`: the statistics table, or the data behind the chart. */
export interface HiringAggregation {
  columns: readonly HiringColumn[];
  /** Extra conditions over `r`. */
  where?: readonly string[];
  /** GROUP BY clause body over `r`. */
  groupBy?: string;
  /** ORDER BY clause body; must be deterministic for stable pagination. */
  orderBy?: string;
}

export interface HiringChartSpec {
  kind: HiringChartKind;
  title: string;
  /** Column key (of the summary) naming each slice / bar. */
  category: string;
  /** Column keys (of the summary) plotted as values. */
  series: readonly { key: string; label: string }[];
  format: HiringValueFormat;
  /** Only the first N data points (summary order) are plotted. */
  limit?: number;
  /**
   * The summary is a single totals row: each series becomes one data point
   * (`category` = series label, `value` = the total).
   */
  pivot?: boolean;
}

export type HiringSummaryRow = Record<string, string | number | null>;

export interface HiringHighlight {
  key: string;
  label: string;
  value: number | string | null;
  text: string;
}

/** What a definition's `source` can use: bound parameters and filter conditions. */
export interface HiringSourceContext {
  filters: ParsedHiringFilters;
  /** Binds a value; returns its placeholder ($n). $1 = company id, $2 = time zone. */
  bind(value: unknown): string;
  /** `expr` (timestamptz) falls in the date range (report time zone); TRUE without one. */
  dateMatch(expr: string): string;
  /** `expr` (int department id) is one of the selected departments. */
  departmentMatch(expr: string): string;
  /** `expr` (uuid job listing id) is one of the selected jobs. */
  jobMatch(expr: string): string;
  /** `expr` (source name) is one of the selected sources (case-insensitive). */
  sourceMatch(expr: string): string;
  /** `expr` (uuid user id) is one of the selected recruiters. */
  recruiterMatch(expr: string): string;
  /** `expr` (uuid[]) contains one of the selected recruiters. */
  recruiterOverlap(expr: string): string;
}

export interface HiringInsightDefinition {
  type: HiringInsightType;
  section: HiringInsightSection;
  title: string;
  description: string;
  /** Base file name (without date or extension). */
  filenameBase: string;
  /** Filters this insight accepts; any other filter is rejected (400). */
  filters: readonly HiringFilterKey[];
  /** Filters that must be set ("Please select … and click run"). */
  requiredFilters?: readonly HiringFilterKey[];
  /** Label of the date filter in the UI; null when there is none. */
  dateFilterLabel: string | null;
  /** SELECT producing the `r` rows; every filter value must be bound through `ctx`. */
  source: (ctx: HiringSourceContext) => string;
  /** The statistics table (paginated, downloadable). */
  table: HiringAggregation;
  /** SQL expressions over `r` matched by `search`. */
  searchColumns?: readonly string[];
  /** Data behind the chart and highlights; defaults to the table. */
  summary?: HiringAggregation;
  chart: HiringChartSpec;
  /** Highlights ("Most sourced from", ...) from all summary rows. */
  highlights: (rows: HiringSummaryRow[]) => HiringHighlight[];
}

/** An insight listed in the navigation that HRMS has no data for yet. */
export interface UnavailableHiringInsight {
  type: HiringInsightType;
  section: HiringInsightSection;
  title: string;
  description: string;
  reason: string;
}

/** A parameterised SQL statement. */
export interface BuiltSqlQuery {
  sql: string;
  params: unknown[];
}

/** Normalised filters after parsing the request; dates already resolved from presets. */
export interface ParsedHiringFilters {
  from_date?: string;
  to_date?: string;
  department_ids: number[];
  job_listing_ids: string[];
  recruiter_ids: string[];
  sources: string[];
  search?: string;
}
