/**
 * Internal contracts for payroll report definitions. Every report selects
 * from one source CTE `src` (one row per report row) joined to the shared
 * employee CTE `e`; see payroll-report.query.ts.
 */
import type { PayrollReportFilterKey, PayrollReportType } from './payroll-report.dto';
import type { ReportFormat } from '../../report.types';

/**
 * How a column value is normalised.
 * - text: string; `fallback` when empty
 * - date: SQL gives YYYY-MM-DD; "16 Dec 2026" in files
 * - datetime: ISO timestamp in JSON; "16 Dec 2026 09:30" (UTC) in files
 * - money / number: number (null when empty); files show the number or `fallback`
 */
export type PayrollColumnKind = 'text' | 'date' | 'datetime' | 'money' | 'number';

export interface PayrollStaticColumn {
  /** JSON key; also the SQL alias. */
  key: string;
  /** Column header (matches the Keka report headings). */
  label: string;
  kind: PayrollColumnKind;
  /** SQL over `src` / `e`. Labels are computed in SQL; dates must be a `date`. */
  sql: string;
  fallback?: string;
  /** JSON-only companion of another column (e.g. a user id to link a name). */
  detailOf?: string;
  /** Not shown until picked in Customise Columns (e.g. Frequency). */
  hidden?: boolean;
  /**
   * Computed from the salary breakup in the row mapper (totals); the SQL value
   * is ignored. See `computed` in payroll-report.query.ts.
   */
  computed?:
    | 'earnings_total'
    | 'net_pay'
    | 'inside_total'
    | 'outside_total'
    | 'inside_outside_total'
    | 'frequency';
  /** A yearly amount: divided by 12 when the report shows monthly amounts. */
  scaled?: boolean;
}

/**
 * Where the company's own columns go:
 * - earnings: salary components that are earnings (Basic, HRA, ...)
 * - other_components: contributions and deductions (PF Employee, PF - Employer, ...)
 * - inside_components / outside_components: by the pay group's Part of CTC / Outside CTC setting
 * - bonus_types: one column per bonus type of the company
 */
export type PayrollDynamicGroup =
  'earnings' | 'other_components' | 'inside_components' | 'outside_components' | 'bonus_types';

export interface PayrollDynamicSlot {
  dynamic: PayrollDynamicGroup;
}

export type PayrollColumnEntry = PayrollStaticColumn | PayrollDynamicSlot;

export const isDynamicSlot = (entry: PayrollColumnEntry): entry is PayrollDynamicSlot =>
  'dynamic' in entry;

/** A runnable report. */
export interface PayrollReportDefinition {
  type: PayrollReportType;
  title: string;
  description: string;
  /** Base file name (without date or extension). */
  filenameBase: string;
  /** Filters this report accepts; any other filter is rejected (400). */
  filters: readonly PayrollReportFilterKey[];
  /** Filters that must be set ("Please select … and click run to view the report"). */
  requiredFilters: readonly PayrollReportFilterKey[];
  /** Columns in Keka's order, with slots for the company's components and bonus types. */
  columns: readonly PayrollColumnEntry[];
  /**
   * Source CTE body: one row per report row, with `user_id` (joined to the
   * employee CTE) and the columns the definition's SQL reads as `src.*`.
   * `$1` = company id, `$2` = report time zone. Must not reference other params.
   */
  source: string;
  /** Salary breakup JSON of the row (`{ items | components: [...] }`), for component columns and totals. */
  breakupSql?: string;
  /** JSON object bonus type -> amount, for bonus type columns. */
  bonusesSql?: string;
  /** Pay group of the row for the pay group / country / currency filters (default e.pay_group_id). */
  payGroupSql?: string;
  /** Remuneration type of the row for its filter, normalised to e.g. ANNUAL. */
  remunerationSql?: string;
  /** Date the Date Range filter applies to. */
  dateSql?: string;
  /** Date the Financial Year filter applies to. */
  financialYearSql?: string;
  /** Extra WHERE conditions (static SQL). */
  where?: readonly string[];
  /** ORDER BY clause body; must be deterministic for stable pagination. */
  orderBy: string;
  /** Download formats offered for the report. */
  formats: readonly ReportFormat[];
  /** Defaults to true. */
  schedulable?: boolean;
}

/** A report Keka lists that HRMS has no data for yet. */
export interface UnavailablePayrollReport {
  type: PayrollReportType;
  title: string;
  description: string;
  reason: string;
  filters: readonly PayrollReportFilterKey[];
  requiredFilters: readonly PayrollReportFilterKey[];
  /** Keka's column headings, for the catalog. */
  columns: readonly string[];
  formats: readonly ReportFormat[];
}

/** A salary component of the company, as a column. */
export interface PayrollComponentColumn {
  /** `comp_<code>`. */
  key: string;
  label: string;
  /** Normalised code (A-Z0-9_) used to match breakup items. */
  code: string;
  /** Normalised name, also matched. */
  nameCode: string;
  /** EARNING / ALLOWANCE / BONUS count as earnings; the rest as other components. */
  earning: boolean;
  /** DEDUCTION category (subtracted for Net Pay). */
  deduction: boolean;
  /** Some pay group of the company pays it outside the salary structure (Outside CTC). */
  outside: boolean;
}

/** A bonus type of the company, as a column. */
export interface PayrollBonusColumn {
  /** `bonus_<slug>`. */
  key: string;
  label: string;
  /** employee_bonus.bonus_type as stored. */
  type: string;
}

/** What the row mapper needs beyond the SQL row (company columns, frequency). */
export interface PayrollRowContext {
  components: readonly PayrollComponentColumn[];
  bonusTypes: readonly PayrollBonusColumn[];
  /** Pay group id -> normalised codes of components paid outside the structure (Outside CTC). */
  outsideCodes: ReadonlyMap<string, ReadonlySet<string>>;
  /** Divide yearly amounts by 12 (Current Salary Structure, MONTHLY). */
  monthly: boolean;
}

/** A column as shown: static or company-specific. */
export interface PayrollOutputColumn {
  key: string;
  label: string;
  kind: PayrollColumnKind;
  hidden?: boolean;
}

/** A parameterised SQL statement. */
export interface BuiltSqlQuery {
  sql: string;
  params: unknown[];
}

export interface BuiltPayrollReportQuery {
  rows: BuiltSqlQuery;
  count: BuiltSqlQuery;
}

/** Normalised filters after parsing; date presets already resolved. */
export interface ParsedPayrollReportFilters {
  country?: string;
  currency?: string;
  pay_group_ids: string[];
  from_date?: string;
  to_date?: string;
  financial_year_from?: string;
  financial_year_to?: string;
  remuneration_types: string[];
  frequency?: string;
  employment_statuses: string[];
  job_title_ids: string[];
  cost_center_ids: string[];
  business_unit_ids: string[];
  department_ids: string[];
  location_ids: string[];
  search?: string;
  /** "Contains" column filters in request order; keys validated. */
  column_filters: { key: string; text: string }[];
}

export type PayrollReportRow = Record<string, string | number | null>;
