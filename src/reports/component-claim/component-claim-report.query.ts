/**
 * Component Claim Reports: SQL and rows.
 *
 * HRMS's own reimbursable claims screen (payroll-tax-accounting-admin
 * reimbursableClaims) defines the figures, and these reports follow it:
 * - a reimbursable component is one that allows claims
 *   (allow_employee_level_override);
 * - the amount it **accrues** in a month is its line in the employee's
 *   payroll calculation (prorated amount, else amount);
 * - **claims** are payroll_salary_component_claim rows for the month
 *   (run_start_date, else claim_date); approved / paid ones count as **paid**
 *   (approved amount, else the claimed amount);
 * - the unclaimed balance carries forward: accrued so far - claimed so far.
 *
 * Unlike that screen, only finalized payroll counts (latest calculation per
 * employee, pay group, month and run) and rejected claims do not use up the
 * balance.
 */
import { BadRequestException } from '@nestjs/common';
import { ParamBinder } from '../employee/employee-query-base.js';
import { reportTimeZone } from '../helpdesk/helpdesk-report.query';
import { EMPLOYEE_CTE, financialYearRange } from '../payroll/payroll-report.query';
import { EXTRA_CTE } from '../payroll-run/payroll-run-report.query';
import { PayrollMonth } from '../payroll-run/dto/payroll-run-report.dto';
import {
  ComponentClaimReportType,
  type ComponentClaimFilterKey,
  type ComponentClaimReportFiltersDTO,
} from './dto/component-claim-report.dto';

/** JSON previews are capped; full data is available through exports. */
export const COMPONENT_CLAIM_MAX_PAGE_SIZE = 500;
const MAX_COLUMN_FILTER_LENGTH = 100;
export const NOT_AVAILABLE = 'Not Available';
/** HRMS keeps the unclaimed balance (no year-end payout or lapse). */
export const CARRY_FORWARD = 'Carry Forward';

export type ClaimColumnKind = 'text' | 'money';

export interface ClaimColumn {
  key: string;
  label: string;
  kind: ClaimColumnKind;
  /** SQL over src / e (employee) / ex (extra) / rpg (pay group). */
  sql: string;
  /** Shown when the value is empty. */
  fallback?: string;
  /** JSON-only companion of another column (employee_user_id of employee_name). */
  detailOf?: string;
}

export interface ComponentClaimReportDefinition {
  type: ComponentClaimReportType;
  /** Generic title (schedule list); the dialog title is per component. */
  title: string;
  description: string;
  /** "Annual <name> Claim Report" / "<name>". */
  titleFor: (component: string) => string;
  /** "<name> Annual Statement ." / "<name>." (the dialog subtitle). */
  subtitleFor: (component: string) => string;
  filters: ComponentClaimFilterKey[];
  requiredFilters: ComponentClaimFilterKey[];
  columns: ClaimColumn[];
  /** Joins PAN and other per-user extras as `ex`. */
  extra?: boolean;
}

// --- Columns ----------------------------------------------------------------------------

const text = (key: string, label: string, sql: string, extra: Partial<ClaimColumn> = {}) =>
  ({ key, label, kind: 'text', sql, ...extra }) as ClaimColumn;
const money = (key: string, label: string, sql: string): ClaimColumn => ({
  key,
  label,
  kind: 'money',
  sql: `ROUND((${sql})::numeric, 2)`,
});

const EMPLOYEE: ClaimColumn[] = [
  text('employee_number', 'Employee Number', 'e.employee_number'),
  text('employee_name', 'Employee Name', 'e.employee_name'),
  text('employee_user_id', 'Employee User Id', 'e.user_id::text', { detailOf: 'employee_name' }),
  text('pay_group', 'Pay Group', 'COALESCE(rpg.pay_group_name, e.pay_group)'),
  text(
    'employment_status',
    'Employment Status',
    "CASE e.employment_bucket WHEN 'RELIEVED' THEN 'Relieved' ELSE 'Working' END",
  ),
  text('worker_type', 'Worker Type', 'e.worker_type'),
  text('job_title', 'Job Title', 'e.job_title'),
  text('department', 'Department', 'e.department'),
  text('sub_department', 'Sub Department', 'NULL::text', { fallback: NOT_AVAILABLE }),
  text('location', 'Location', 'e.location'),
  text('business_unit', 'Business Unit', 'e.business_unit'),
  text('cost_center', 'Cost Center', 'e.cost_center'),
];

const ORG_FILTERS: ComponentClaimFilterKey[] = [
  'employment_status',
  'job_title_ids',
  'cost_center_ids',
  'business_unit_ids',
  'department_ids',
  'location_ids',
  'search',
  'column_filters',
];

const T = ComponentClaimReportType;

export const COMPONENT_CLAIM_DEFINITIONS: ReadonlyMap<
  ComponentClaimReportType,
  ComponentClaimReportDefinition
> = new Map([
  [
    T.ANNUAL,
    {
      type: T.ANNUAL,
      title: 'Annual Component Claim Report',
      description: 'View annual reimbursable component statement for selected financial year.',
      titleFor: (name: string) => `Annual ${name} Claim Report`,
      subtitleFor: (name: string) => `${name} Annual Statement .`,
      filters: ['component_id', 'pay_group_ids', 'financial_year', ...ORG_FILTERS],
      requiredFilters: ['component_id', 'pay_group_ids', 'financial_year'],
      extra: true,
      columns: [
        ...EMPLOYEE,
        text('pan_number', 'PAN Number', 'ex.pan_number'),
        money('total_accrued', 'Total Accrued', 'src.accrued'),
        money('claimed_amount', 'Claimed Amount', 'src.claimed'),
        money('paid_amount', 'Paid Amount', 'src.paid'),
        money('paid_as_taxable_amount', 'Paid as Taxable Amount', '0'),
        money('voided_amount', 'Voided Amount', '0'),
        money('remaining_balance', 'Remaining Balance', 'src.accrued - src.paid'),
      ],
    },
  ],
  [
    T.MONTHLY,
    {
      type: T.MONTHLY,
      title: 'Component Claim Report',
      description:
        'View reimbursable component claim details for the selected month (Accumulated, Claimed, Pending Claim Amount).',
      titleFor: (name: string) => name,
      subtitleFor: (name: string) => `${name}.`,
      filters: ['component_id', 'pay_group_ids', 'year', 'month', ...ORG_FILTERS],
      requiredFilters: ['component_id', 'pay_group_ids', 'year', 'month'],
      columns: [
        ...EMPLOYEE,
        money(
          'regular_accumulated_amount_for_month',
          'Regular Accumulated Amount For Month',
          'src.accrued',
        ),
        money('arrear_accumulated_amount_for_month', 'Arrear Accumulated Amount For Month', '0'),
        money(
          'total_accumulated_amount_for_month',
          'Total Accumulated Amount For Month',
          'src.accrued',
        ),
        money('paid_amount_for_month', 'Paid Amount For Month', 'src.paid'),
        money('total_unclaimed_amount', 'Total Unclaimed Amount', 'src.unclaimed_to_date'),
        text('unclaimed_amount_action', 'Unclaimed Amount Action', `'${CARRY_FORWARD}'::text`),
        money('pending_claim_amount_in_month', 'Pending Claim Amount in Month', 'src.pending'),
      ],
    },
  ],
]);

export function getComponentClaimDefinition(type: ComponentClaimReportType) {
  const definition = COMPONENT_CLAIM_DEFINITIONS.get(type);
  if (!definition) throw new BadRequestException(`Unknown component claim report "${type}".`);
  return definition;
}

/** Columns a user can pick (employee_user_id rides along with employee_name). */
export const visibleColumns = (definition: ComponentClaimReportDefinition) =>
  definition.columns.filter((column) => !column.detailOf);

// --- Filters ------------------------------------------------------------------------------

export interface ParsedClaimFilters {
  component_id: string;
  pay_group_ids: string[];
  /** Payroll month indexes (year * 12 + month - 1) of the period. */
  from: number;
  to: number;
  employment_statuses: string[];
  job_title_ids: string[];
  cost_center_ids: string[];
  business_unit_ids: string[];
  department_ids: string[];
  location_ids: string[];
  search?: string;
  column_filters: { key: string; text: string }[];
}

const FILTER_FIELDS: Record<keyof ComponentClaimReportFiltersDTO, ComponentClaimFilterKey> = {
  component_id: 'component_id',
  pay_group_ids: 'pay_group_ids',
  financial_year: 'financial_year',
  year: 'year',
  month: 'month',
  employment_status: 'employment_status',
  job_title_ids: 'job_title_ids',
  cost_center_ids: 'cost_center_ids',
  business_unit_ids: 'business_unit_ids',
  department_ids: 'department_ids',
  location_ids: 'location_ids',
  search: 'search',
  column_filters: 'column_filters',
};

/** Names in "Please select … and click run to view the report" (as on the Keka page). */
const REQUIRED_LABELS: Partial<Record<ComponentClaimFilterKey, string>> = {
  component_id: 'Component',
  pay_group_ids: 'Pay Group',
  financial_year: 'Financial Year',
  year: 'Year',
  month: 'Month',
};

const MONTHS = Object.values(PayrollMonth);
const csv = (value: string | undefined): string[] => [
  ...new Set(
    (value ?? '')
      .split(',')
      .map((v) => v.trim())
      .filter(Boolean),
  ),
];
const isProvided = (value: unknown) =>
  value !== undefined &&
  value !== null &&
  value !== '' &&
  !(typeof value === 'object' && !Object.keys(value).length);
const monthIndex = (day: string) => Number(day.slice(0, 4)) * 12 + Number(day.slice(5, 7)) - 1;

function assertColumnFilters(
  definition: ComponentClaimReportDefinition,
  raw: Record<string, unknown> | undefined,
): { key: string; text: string }[] {
  if (!raw) return [];
  const known = new Set(
    visibleColumns(definition)
      .filter((column) => column.kind === 'text')
      .map((column) => column.key),
  );
  const entries: { key: string; text: string }[] = [];
  const invalid: string[] = [];
  for (const [key, value] of Object.entries(raw)) {
    if (!known.has(key)) {
      invalid.push(key);
      continue;
    }
    if (value === null || value === undefined) continue;
    if (typeof value !== 'string' && typeof value !== 'number')
      throw new BadRequestException(`column_filters.${key} must be text.`);
    const value_ = String(value).trim();
    if (value_.length > MAX_COLUMN_FILTER_LENGTH)
      throw new BadRequestException(
        `column_filters.${key} must be at most ${MAX_COLUMN_FILTER_LENGTH} characters.`,
      );
    if (value_) entries.push({ key, text: value_ });
  }
  if (invalid.length)
    throw new BadRequestException(
      `Column filters are not available for ${definition.title} column(s): ${invalid.join(', ')}.`,
    );
  return entries;
}

/**
 * Checks that only the report's filters are used and the required ones are
 * set ("Please select Pay Group, Financial Year and click run to view the
 * report"), and resolves the period.
 */
export function parseClaimFilters(
  definition: ComponentClaimReportDefinition,
  dto: ComponentClaimReportFiltersDTO,
): ParsedClaimFilters {
  const unsupported = (
    Object.keys(FILTER_FIELDS) as (keyof ComponentClaimReportFiltersDTO)[]
  ).filter((field) => isProvided(dto[field]) && !definition.filters.includes(FILTER_FIELDS[field]));
  if (unsupported.length)
    throw new BadRequestException(
      `${definition.title} does not support filter(s): ${unsupported.join(', ')}`,
    );
  const missing = definition.requiredFilters.filter((key) =>
    key === 'pay_group_ids'
      ? !csv(dto.pay_group_ids).length
      : !isProvided(dto[key as keyof ComponentClaimReportFiltersDTO]),
  );
  if (missing.length)
    throw new BadRequestException(
      `Please select ${missing.map((key) => REQUIRED_LABELS[key] ?? key).join(', ')} and click run to view the report`,
    );

  let from: number;
  let to: number;
  if (definition.type === T.ANNUAL) {
    const fy = financialYearRange(dto.financial_year!);
    from = monthIndex(fy.from);
    to = monthIndex(fy.to);
  } else {
    from = to = Number(dto.year) * 12 + MONTHS.indexOf(dto.month!);
  }
  return {
    component_id: dto.component_id!.toLowerCase(),
    pay_group_ids: csv(dto.pay_group_ids).map((id) => id.toLowerCase()),
    from,
    to,
    employment_statuses: csv(dto.employment_status),
    job_title_ids: csv(dto.job_title_ids),
    cost_center_ids: csv(dto.cost_center_ids),
    business_unit_ids: csv(dto.business_unit_ids),
    department_ids: csv(dto.department_ids),
    location_ids: csv(dto.location_ids),
    search: dto.search?.trim() || undefined,
    column_filters: assertColumnFilters(definition, dto.column_filters),
  };
}

/** The validated filters as stored on a view/schedule/export (only the ones provided). */
export function claimFiltersForStorage(dto: ComponentClaimReportFiltersDTO) {
  return Object.fromEntries(
    (Object.keys(FILTER_FIELDS) as (keyof ComponentClaimReportFiltersDTO)[])
      .filter((field) => isProvided(dto[field]))
      .map((field) => [field, dto[field]]),
  );
}

/** Validates chosen column keys (display order); empty means every column. */
export function resolveClaimColumnKeys(
  definition: ComponentClaimReportDefinition,
  keys: readonly string[] | undefined,
): string[] {
  if (!keys?.length) return [];
  const known = new Set(visibleColumns(definition).map((column) => column.key));
  const unique = [...new Set(keys.map((key) => key.trim()).filter(Boolean))];
  const unknown = unique.filter((key) => !known.has(key));
  if (unknown.length)
    throw new BadRequestException(
      `Unknown column(s) for ${definition.title}: ${unknown.join(', ')}. See GET /reports/component-claims/${definition.type}/columns.`,
    );
  return unique;
}

/** The columns a run or file shows: the chosen keys, or every column. */
export function outputClaimColumns(
  definition: ComponentClaimReportDefinition,
  chosen: readonly string[] | undefined,
): ClaimColumn[] {
  const all = visibleColumns(definition);
  if (!chosen?.length) return all;
  const byKey = new Map(all.map((column) => [column.key, column]));
  return chosen.flatMap((key) => (byKey.has(key) ? [byKey.get(key)!] : []));
}

// --- SQL -----------------------------------------------------------------------------------

const escapeLike = (value: string) => value.replace(/[\\%_]/g, (ch) => `\\${ch}`);

/** A JSON value as numeric when it is a number (or numeric text), else NULL. */
const jsonNumeric = (expr: string) =>
  `CASE WHEN jsonb_typeof(${expr}) = 'number' THEN (${expr} #>> '{}')::numeric
     WHEN jsonb_typeof(${expr}) = 'string' AND (${expr} #>> '{}') ~ '^-?[0-9]+(\\.[0-9]+)?$'
     THEN (${expr} #>> '{}')::numeric END`;

/**
 * Rows and count queries. `$1` is the company, `$2` the report time zone;
 * every filter value is bound.
 */
export function buildClaimQuery(
  definition: ComponentClaimReportDefinition,
  companyId: string,
  filters: ParsedClaimFilters,
  page?: { limit: number; offset: number },
) {
  const binder = new ParamBinder();
  const bind = (value: unknown) => binder.bind(value);
  bind(companyId); // $1
  bind(reportTimeZone()); // $2
  const component = bind(filters.component_id);
  const from = bind(filters.from);
  const to = bind(filters.to);
  // Annual figures are the year's; the monthly unclaimed balance is everything up to the month.
  const lowest = definition.type === T.ANNUAL ? from : '0';
  const inPeriod = `a.period BETWEEN ${from} AND ${to} AND a.pay_group_id = ANY(${bind(filters.pay_group_ids)}::text[])`;

  const source = `cmp AS (
  SELECT UPPER(TRIM(sc.component_code)) AS code
  FROM payroll_salary_component sc
  WHERE sc.payroll_salary_component_id = ${component}::uuid
    AND sc.organization_id = $1::uuid AND sc.deleted_at IS NULL
),
calc AS (
  SELECT DISTINCT ON (c.employee_id, c.pay_group_id, c.payroll_year, c.payroll_month,
      COALESCE(c.payroll_run_id::text, c.payroll_type))
    c.employee_id AS user_id, c.pay_group_id::text AS pay_group_id,
    c.payroll_year * 12 + c.payroll_month - 1 AS period, c.component_breakup
  FROM payroll_employee_calculations c
  LEFT JOIN payroll_run r ON r.payroll_run_id = c.payroll_run_id AND r.deleted_at IS NULL
  WHERE c.organization_id = $1::uuid AND c.deleted_at IS NULL AND c.status = 'FINALIZED'
    AND COALESCE(r.status, '') <> 'CANCELLED'
    AND c.payroll_year * 12 + c.payroll_month - 1 BETWEEN ${lowest} AND ${to}
  ORDER BY c.employee_id, c.pay_group_id, c.payroll_year, c.payroll_month,
    COALESCE(c.payroll_run_id::text, c.payroll_type), c.created_at DESC
),
act AS (
  SELECT k.user_id, k.pay_group_id, k.period,
    SUM(COALESCE(${jsonNumeric("line -> 'prorated_amount'")}, ${jsonNumeric("line -> 'amount'")}, 0)) AS accrued,
    0::numeric AS claimed, 0::numeric AS paid, 0::numeric AS pending
  FROM calc k
  CROSS JOIN LATERAL jsonb_array_elements(
    CASE WHEN jsonb_typeof(k.component_breakup) = 'array' THEN k.component_breakup ELSE '[]'::jsonb END) line
  WHERE UPPER(TRIM(line ->> 'component_code')) = (SELECT code FROM cmp)
  GROUP BY k.user_id, k.pay_group_id, k.period
  UNION ALL
  SELECT cl.employee_id, COALESCE(cl.payroll_pay_group_id::text, e.pay_group_id),
    (EXTRACT(YEAR FROM cd.day) * 12 + EXTRACT(MONTH FROM cd.day) - 1)::int,
    0::numeric,
    CASE WHEN cl.status <> 'REJECTED' THEN cl.claim_amount ELSE 0 END,
    CASE WHEN cl.status IN ('APPROVED', 'PARTIALLY_APPROVED', 'PAID')
      THEN COALESCE(cl.approved_amount, cl.claim_amount) ELSE 0 END,
    CASE WHEN cl.status = 'PENDING' THEN cl.claim_amount ELSE 0 END
  FROM payroll_salary_component_claim cl
  CROSS JOIN LATERAL (SELECT COALESCE(cl.run_start_date, cl.claim_date) AS day) cd
  LEFT JOIN e ON e.user_id = cl.employee_id
  WHERE cl.organization_id = $1::uuid AND cl.payroll_salary_component_id = ${component}::uuid
    AND cl.deleted_at IS NULL
    AND (EXTRACT(YEAR FROM cd.day) * 12 + EXTRACT(MONTH FROM cd.day) - 1)::int BETWEEN ${lowest} AND ${to}
),
src AS (
  SELECT a.user_id,
    MAX(a.pay_group_id) FILTER (WHERE ${inPeriod}) AS pay_group_id,
    COALESCE(SUM(a.accrued) FILTER (WHERE ${inPeriod}), 0) AS accrued,
    COALESCE(SUM(a.claimed) FILTER (WHERE ${inPeriod}), 0) AS claimed,
    COALESCE(SUM(a.paid) FILTER (WHERE ${inPeriod}), 0) AS paid,
    COALESCE(SUM(a.pending) FILTER (WHERE ${inPeriod}), 0) AS pending,
    COALESCE(SUM(a.accrued), 0) - COALESCE(SUM(a.claimed), 0) AS unclaimed_to_date
  FROM act a
  GROUP BY a.user_id
  HAVING bool_or(${inPeriod})
)`;

  const where: string[] = [];
  const anyOf = (sql: string, values: string[]) => {
    if (values.length) where.push(`${sql} = ANY(${bind(values)}::text[])`);
  };
  anyOf('e.employment_bucket', filters.employment_statuses);
  anyOf('e.job_title_id', filters.job_title_ids);
  anyOf('e.cost_center_id', filters.cost_center_ids);
  anyOf('e.business_unit_id', filters.business_unit_ids);
  anyOf('e.department_id', filters.department_ids);
  anyOf('e.location_id', filters.location_ids);
  if (filters.search) {
    const pattern = bind(`%${escapeLike(filters.search)}%`);
    where.push(`(e.employee_number ILIKE ${pattern} OR e.employee_name ILIKE ${pattern})`);
  }
  const byKey = new Map(definition.columns.map((column) => [column.key, column]));
  for (const { key, text: value } of filters.column_filters) {
    const column = byKey.get(key)!;
    const shown = column.fallback
      ? `COALESCE(NULLIF((${column.sql})::text, ''), '${column.fallback}')`
      : `COALESCE((${column.sql})::text, '')`;
    where.push(`${shown} ILIKE ${bind(`%${escapeLike(value)}%`)}`);
  }

  // The count query must not carry the paging parameters.
  const countParams = [...binder.params];
  const ctes = [`e AS (\n${EMPLOYEE_CTE}\n)`];
  if (definition.extra) ctes.push(`ex AS (\n${EXTRA_CTE}\n)`);
  ctes.push(source);
  const cte = `WITH ${ctes.join(',\n')}`;
  const body = `FROM src
JOIN e ON e.user_id = src.user_id${definition.extra ? '\nLEFT JOIN ex ON ex.user_id = src.user_id' : ''}
LEFT JOIN payroll_pay_group rpg ON rpg.payroll_pay_group_id::text = src.pay_group_id
  AND rpg.organization_id = $1::uuid${where.length ? `\nWHERE ${where.join('\n  AND ')}` : ''}`;
  const selected = definition.columns.map((column) => `${column.sql} AS "${column.key}"`);
  let rows = `${cte}\nSELECT ${selected.join(',\n  ')}\n${body}
ORDER BY e.employee_number ASC NULLS LAST, e.employee_name ASC NULLS LAST, e.user_id`;
  if (page) rows += `\nLIMIT ${bind(page.limit)} OFFSET ${bind(page.offset)}`;
  return {
    rows: { sql: rows, params: binder.params },
    count: { sql: `${cte}\nSELECT COUNT(*)::int AS total ${body}`, params: countParams },
  };
}

// --- Rows -----------------------------------------------------------------------------------

export type ClaimRow = Record<string, string | number | null>;

const isEmpty = (value: unknown) =>
  value === null || value === undefined || (typeof value === 'string' && value.trim() === '');

/** Every value of a report row, normalised (money as numbers, fallbacks for text). */
export function claimRowValues(
  definition: ComponentClaimReportDefinition,
  raw: Record<string, unknown>,
): ClaimRow {
  const row: ClaimRow = {};
  for (const column of definition.columns) {
    const value = raw[column.key];
    if (column.kind === 'money') {
      const n = isEmpty(value) ? 0 : Number(value);
      row[column.key] = Number.isFinite(n) ? Math.round(n * 100) / 100 : 0;
    } else
      row[column.key] = isEmpty(value)
        ? (column.fallback ?? '')
        : typeof value === 'string' || typeof value === 'number'
          ? String(value)
          : JSON.stringify(value);
  }
  return row;
}

/** API row: the output columns' values; employee_user_id follows employee_name. */
export function toClaimJsonRow(
  definition: ComponentClaimReportDefinition,
  values: ClaimRow,
  columns: readonly ClaimColumn[],
): ClaimRow {
  const details = definition.columns.filter((column) => column.detailOf);
  const picked: ClaimRow = {};
  for (const { key } of columns) {
    picked[key] = values[key] ?? null;
    for (const detail of details.filter((column) => column.detailOf === key))
      picked[detail.key] = values[detail.key] ?? null;
  }
  return picked;
}

/** File row: column headings with values. */
export function toClaimFileRow(values: ClaimRow, columns: readonly ClaimColumn[]) {
  const row: Record<string, unknown> = {};
  for (const { key, label } of columns) row[label] = values[key] ?? '';
  return row;
}
