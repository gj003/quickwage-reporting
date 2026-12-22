import type { ReportFormat } from '../../report.types';
import type { PayrollComponentColumn } from '../../payroll/dto/payroll-report-definition.dto';
import type { RunAmounts } from '../payroll-run-report.amounts';
import type { PayrollRunFilterKey, PayrollRunReportType } from './payroll-run-report.dto';

export type RunColumnKind = 'text' | 'date' | 'money' | 'number' | 'percent';

/** A payroll month as (year, month 1-12). */
export interface RunPeriod {
  year: number;
  month: number;
}

export interface ParsedRunFilters {
  country?: string;
  pay_group_ids: string[];
  period?: RunPeriod;
  one?: RunPeriod;
  two?: RunPeriod;
  from?: RunPeriod;
  to?: RunPeriod;
  /** Financial year (April - March) as payroll months. */
  financial_year?: { from: RunPeriod; to: RunPeriod };
  bonus_type?: string;
  bonus_cycle?: { from: string; to: string };
  legal_entity_ids: string[];
  proof_submission_statuses: string[];
  /** PF establishment code (PF statutory forms). */
  pf_establishment_id?: string;
  /** ESI establishment code (ESI statutory forms). */
  establishment_id?: string;
  /** State names (PT / LWF reports). */
  states: string[];
  /** Loan categories (loan reports). */
  loan_categories: string[];
  /** The Year filter alone (LWF forms: a calendar year, the month optional). */
  year?: number;
  /** ECR_V2 or ARREAR_ECR. */
  ecr_file_type?: string;
  /** CONSOLIDATED (default), REGULAR or OFF_CYCLE. */
  payroll_tab?: string;
  date_from?: string;
  date_to?: string;
  employment_statuses: string[];
  job_title_ids: string[];
  cost_center_ids: string[];
  business_unit_ids: string[];
  department_ids: string[];
  location_ids: string[];
  search?: string;
  column_filters: { key: string; text: string }[];
}

/** What computed columns and summaries see for one source row. */
export interface RunRowData {
  /** The source row (`src` of the report SQL) as JSON. */
  src: Record<string, unknown>;
  /** Date of joining and exit date (YYYY-MM-DD) of the employee. */
  joined: string | null;
  exited: string | null;
  /** Totals of src.calcs (comparison reports: the first month). */
  a: RunAmounts;
  /** Totals of src.calcs_two (comparison reports: the second month). */
  b: RunAmounts;
  filters: ParsedRunFilters;
  /** Totals of the src.calcs of one payroll month (YTD month columns). */
  inMonth: (period: RunPeriod) => RunAmounts;
}

export interface RunStaticColumn {
  key: string;
  label: string;
  kind: RunColumnKind;
  /** SQL over src / e (employee) / ex (extra) / rpg (pay group) / le / fin; filterable. */
  sql?: string;
  /** Computed in TypeScript (money from the calculations, comparisons, ...). */
  value?: (row: RunRowData) => unknown;
  /** Turns the SQL value into the shown one (e.g. country code -> name). */
  format?: (value: unknown) => unknown;
  /** Heading for the selected filters, e.g. "Gross Pay-Mar 2026". */
  labelFor?: (filters: ParsedRunFilters) => string;
  /** Shown when the value is empty (e.g. Not Available). */
  fallback?: string;
  /** Picked in Customise Columns only (not shown by default). */
  hidden?: boolean;
  /** JSON-only companion of another column (employee_user_id of employee_name). */
  detailOf?: string;
}

/** Where the company's earning components (comp_*) go in the column order. */
export interface RunComponentSlot {
  components: true;
}

/**
 * Columns repeated for every month of the From / To range (YTD reports):
 * key `<mon>_<yyyy><suffix>` (jan_2026_pf_employee), heading
 * `<mon> <yyyy><label>` (jan 2026 PF Employee), money of that month.
 */
export interface RunMonthSlot {
  months: { suffix: string; label: string; value: (month: RunAmounts) => number }[];
}

export type RunColumn = RunStaticColumn | RunComponentSlot | RunMonthSlot;

export const isComponentSlot = (column: RunColumn): column is RunComponentSlot =>
  'components' in column;

export const isMonthSlot = (column: RunColumn): column is RunMonthSlot => 'months' in column;

/** Builds the report's `src` SQL; values are bound through `bind`. */
export interface RunSourceContext {
  bind: (value: unknown) => string;
  filters: ParsedRunFilters;
  /** Finalized calculations (latest per employee, pay group, month and run) of the given months. */
  calcs: (periods: number[] | { from: number; to: number }, extraWhere?: string) => string;
  /** Latest calculation per employee and month (regular or F&F, any status), for the payroll status reports. */
  statusCalcs: (periods: number[]) => string;
  /** SQL condition: pay group text expression matches the Pay Group / Country filters. */
  payGroupMatch: (expr: string) => string;
}

export interface RunSummaryContext {
  filters: ParsedRunFilters;
  components: readonly PayrollComponentColumn[];
  /** Normalised component code or name -> accounting code(s). */
  accountingCodes: Map<string, string>;
}

export interface PayrollRunReportDefinition {
  /** PayrollRunReportType, or another module's type (YTD reports). */
  type: PayrollRunReportType | (string & {});
  title: string;
  description: string;
  filenameBase: string;
  /** Keka offers a grid (view) or only a file (download). */
  output: 'view' | 'download';
  filters: PayrollRunFilterKey[];
  requiredFilters: PayrollRunFilterKey[];
  /** Names of required filters in "Please select …" when Keka names them differently (Exit Date). */
  requiredLabels?: Partial<Record<PayrollRunFilterKey, string>>;
  columns: RunColumn[];
  source: (ctx: RunSourceContext) => string;
  /** Joins the bank and statutory (UAN, PF, ESI) details as `fin`. */
  financial?: boolean;
  orderBy: string;
  /** Summary reports: rows built from all source rows (search matches these rows). */
  summarise?: (rows: RunRowData[], ctx: RunSummaryContext) => Record<string, unknown>[];
  /** Head count: SQL expression of src grouped and counted for the summary tiles. */
  countBy?: string;
  /** Summary tiles: summary key -> money column key, summed over every row. */
  totals?: Record<string, string>;
  /** Summary tiles worked out from every row's values (PF Remittance tiles). */
  tiles?: (rows: PayrollRunRow[]) => Record<string, number>;
  formats: ReportFormat[];
  schedulable?: boolean;
}

export interface UnavailablePayrollRunReport {
  type: PayrollRunReportType | (string & {});
  title: string;
  description: string;
  reason: string;
  filters: PayrollRunFilterKey[];
  requiredFilters: PayrollRunFilterKey[];
  columns: string[];
  formats: ReportFormat[];
}

export type PayrollRunRow = Record<string, string | number | null>;

export interface BuiltRunQuery {
  rows: { sql: string; params: unknown[] };
  count: { sql: string; params: unknown[] };
  /** Head count tiles. */
  counts?: { sql: string; params: unknown[] };
}
