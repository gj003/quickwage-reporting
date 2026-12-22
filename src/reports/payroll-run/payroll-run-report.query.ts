import { BadRequestException } from '@nestjs/common';
import { ParamBinder } from '../employee/employee-query-base.js';
import { displayDate, reportTimeZone, todayIn } from '../helpdesk/helpdesk-report.query';
import { PayrollDatePreset } from '../payroll/dto/payroll-report.dto';
import type { PayrollComponentColumn } from '../payroll/dto/payroll-report-definition.dto';
import {
  COMPONENT_PREFIX,
  EMPLOYEE_CTE,
  datePresetRange,
  financialYearOf,
  financialYearRange,
} from '../payroll/payroll-report.query';
import {
  PayrollMonth,
  type PayrollRunFilterKey,
  type PayrollRunReportFiltersDTO,
} from './dto/payroll-run-report.dto';
import {
  isComponentSlot,
  isMonthSlot,
  type BuiltRunQuery,
  type ParsedRunFilters,
  type PayrollRunReportDefinition,
  type PayrollRunRow,
  type RunColumnKind,
  type RunPeriod,
  type RunRowData,
  type RunStaticColumn,
  type RunSummaryContext,
} from './dto/payroll-run-report-definition.dto';
import { round2, sumCalculations, type RunAmounts } from './payroll-run-report.amounts';
import { periodIndex, periodLabel, runStaticColumns } from './payroll-run-report.definitions';

/** JSON previews are capped; full data is available through exports. */
export const PAYROLL_RUN_REPORT_MAX_PAGE_SIZE = 500;
/** Longest Cost Report month range. */
export const MAX_RANGE_MONTHS = 24;
const MAX_COLUMN_FILTER_LENGTH = 100;

/** Which request property belongs to which filter key. */
const FILTER_FIELDS: Record<keyof PayrollRunReportFiltersDTO, PayrollRunFilterKey> = {
  country: 'country',
  pay_group_ids: 'pay_group_ids',
  year: 'year',
  month: 'month',
  year_one: 'year_one',
  month_one: 'month_one',
  year_two: 'year_two',
  month_two: 'month_two',
  from_year: 'from_year',
  from_month: 'from_month',
  to_year: 'to_year',
  to_month: 'to_month',
  financial_year: 'financial_year',
  bonus_type: 'bonus_type',
  bonus_cycle: 'bonus_cycle',
  legal_entity_ids: 'legal_entity_ids',
  proof_submission_status: 'proof_submission_status',
  pf_establishment_id: 'pf_establishment_id',
  establishment_id: 'establishment_id',
  states: 'states',
  loan_categories: 'loan_categories',
  ecr_file_type: 'ecr_file_type',
  payroll_tab: 'payroll_tab',
  date_preset: 'date_range',
  from_date: 'date_range',
  to_date: 'date_range',
  employment_status: 'employment_status',
  job_title_ids: 'job_title_ids',
  cost_center_ids: 'cost_center_ids',
  business_unit_ids: 'business_unit_ids',
  department_ids: 'department_ids',
  location_ids: 'location_ids',
  search: 'search',
  column_filters: 'column_filters',
};

/** Names in "Please select … and click run" (as on the Keka page). */
const REQUIRED_LABELS: Partial<Record<PayrollRunFilterKey, string>> = {
  pf_establishment_id: 'PF Establishment ID',
  establishment_id: 'Establishment ID',
  states: 'State',
  loan_categories: 'Loan Category',
  ecr_file_type: 'ECR File Type',
  legal_entity_ids: 'Legal entity',
  pay_group_ids: 'Pay Group',
  year: 'Year',
  month: 'Month',
  year_one: 'Year One',
  month_one: 'Month One',
  year_two: 'Year Two',
  month_two: 'Month Two',
  from_year: 'From Year',
  from_month: 'From Month',
  to_year: 'To Year',
  to_month: 'To Month',
  financial_year: 'Financial Year',
  bonus_type: 'Bonus',
  bonus_cycle: 'Bonus Cycle',
  date_range: 'Date Range',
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

const period = (year?: string, month?: PayrollMonth): RunPeriod | undefined =>
  year && month ? { year: Number(year), month: MONTHS.indexOf(month) + 1 } : undefined;

/** Text and date columns with SQL: the ones "contains" column filters can use. */
const filterableColumns = (definition: PayrollRunReportDefinition) =>
  runStaticColumns(definition).filter(
    (column) =>
      !column.detailOf &&
      (column.kind === 'text' || column.kind === 'date') &&
      (definition.summarise ? true : !!column.sql && !column.value),
  );

function assertColumnFilters(
  definition: PayrollRunReportDefinition,
  raw: Record<string, unknown> | undefined,
): { key: string; text: string }[] {
  if (!raw) return [];
  const known = new Set(filterableColumns(definition).map((column) => column.key));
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
    const text = String(value).trim();
    if (text.length > MAX_COLUMN_FILTER_LENGTH)
      throw new BadRequestException(
        `column_filters.${key} must be at most ${MAX_COLUMN_FILTER_LENGTH} characters.`,
      );
    if (text) entries.push({ key, text });
  }
  if (invalid.length)
    throw new BadRequestException(
      `Column filters are not available for ${definition.title} column(s): ${invalid.join(', ')}.`,
    );
  return entries;
}

/**
 * Validates that only this report's filters are used and its required ones
 * are set ("Please select Pay Group, Year, Month and click run to view the
 * report"), and resolves months, financial years and date presets.
 */
export function parseRunFilters(
  definition: PayrollRunReportDefinition,
  dto: PayrollRunReportFiltersDTO,
  today = todayIn(reportTimeZone()),
): ParsedRunFilters {
  const unsupported = (Object.keys(FILTER_FIELDS) as (keyof PayrollRunReportFiltersDTO)[]).filter(
    (field) => isProvided(dto[field]) && !definition.filters.includes(FILTER_FIELDS[field]),
  );
  if (unsupported.length)
    throw new BadRequestException(
      `${definition.title} does not support filter(s): ${unsupported.join(', ')}`,
    );

  let range: { from?: string; to?: string } = { from: dto.from_date, to: dto.to_date };
  if (dto.date_preset && dto.date_preset !== PayrollDatePreset.CUSTOM) {
    if (dto.from_date || dto.to_date)
      throw new BadRequestException(
        'Use either date_preset or from_date/to_date (with date_preset CUSTOM), not both.',
      );
    range = datePresetRange(dto.date_preset, today) ?? {};
  }
  const fy = dto.financial_year ? financialYearRange(dto.financial_year) : undefined;
  const cycle = dto.bonus_cycle ? financialYearRange(dto.bonus_cycle) : undefined;
  const toPeriod = (day: string): RunPeriod => ({
    year: Number(day.slice(0, 4)),
    month: Number(day.slice(5, 7)),
  });

  const parsed: ParsedRunFilters = {
    country: dto.country?.toUpperCase(),
    pay_group_ids: csv(dto.pay_group_ids).map((id) => id.toLowerCase()),
    period: period(dto.year, dto.month),
    one: period(dto.year_one, dto.month_one),
    two: period(dto.year_two, dto.month_two),
    from: period(dto.from_year, dto.from_month),
    to: period(dto.to_year, dto.to_month),
    financial_year: fy ? { from: toPeriod(fy.from), to: toPeriod(fy.to) } : undefined,
    bonus_type: dto.bonus_type?.trim() || undefined,
    bonus_cycle: cycle,
    legal_entity_ids: csv(dto.legal_entity_ids).map((id) => id.toLowerCase()),
    proof_submission_statuses: csv(dto.proof_submission_status),
    pf_establishment_id: dto.pf_establishment_id?.trim() || undefined,
    establishment_id: dto.establishment_id?.trim() || undefined,
    states: csv(dto.states),
    loan_categories: csv(dto.loan_categories).map((c) => c.toUpperCase()),
    year: dto.year ? Number(dto.year) : undefined,
    ecr_file_type: dto.ecr_file_type,
    payroll_tab: dto.payroll_tab,
    date_from: range.from,
    date_to: range.to,
    employment_statuses: csv(dto.employment_status),
    job_title_ids: csv(dto.job_title_ids),
    cost_center_ids: csv(dto.cost_center_ids),
    business_unit_ids: csv(dto.business_unit_ids),
    department_ids: csv(dto.department_ids),
    location_ids: csv(dto.location_ids),
    search: dto.search?.trim() || undefined,
    column_filters: assertColumnFilters(definition, dto.column_filters),
  };

  const missing = definition.requiredFilters.filter((key) => {
    if (key === 'pay_group_ids') return !parsed.pay_group_ids.length;
    if (key === 'legal_entity_ids') return !parsed.legal_entity_ids.length;
    if (key === 'date_range') return !parsed.date_from || !parsed.date_to;
    if (key === 'bonus_type') return !parsed.bonus_type;
    if (key === 'pf_establishment_id') return !parsed.pf_establishment_id;
    if (key === 'establishment_id') return !parsed.establishment_id;
    if (key === 'states') return !parsed.states.length;
    if (key === 'loan_categories') return !parsed.loan_categories.length;
    const field = key as keyof PayrollRunReportFiltersDTO;
    return !isProvided(dto[field]);
  });
  if (missing.length) {
    const action =
      definition.output === 'download'
        ? 'and click Run to download the report'
        : 'and click run to view the report';
    throw new BadRequestException(
      `Please select ${missing
        .map((key) => definition.requiredLabels?.[key] ?? REQUIRED_LABELS[key] ?? key)
        .join(', ')} ${action}`,
    );
  }

  if (parsed.one && parsed.two && periodIndex(parsed.two) <= periodIndex(parsed.one))
    throw new BadRequestException('Year Two / Month Two must be after Year One / Month One.');
  if (parsed.from && parsed.to) {
    const months = periodIndex(parsed.to) - periodIndex(parsed.from) + 1;
    if (months < 1)
      throw new BadRequestException(
        'To Year / To Month must not be before From Year / From Month.',
      );
    if (months > MAX_RANGE_MONTHS)
      throw new BadRequestException(`The month range can be at most ${MAX_RANGE_MONTHS} months.`);
  }
  return parsed;
}

/** The validated filters as stored on a view/schedule/export (only the ones provided). */
export function runFiltersForStorage(dto: PayrollRunReportFiltersDTO): Record<string, unknown> {
  return Object.fromEntries(
    (Object.keys(FILTER_FIELDS) as (keyof PayrollRunReportFiltersDTO)[])
      .filter((field) => isProvided(dto[field]))
      .map((field) => [field, dto[field]]),
  );
}

// --- SQL ----------------------------------------------------------------------------------

/** Users of the company ($1) for per-user subqueries. */
const COMPANY_USERS = `SELECT cu.user_id FROM "user" cu WHERE cu.company_id = $1::uuid`;

/**
 * Per user: gender, date of birth, time type, work location state, PAN and the
 * exit date (last working day of an approved or completed exit).
 */
export const EXTRA_CTE = `SELECT u.user_id,
  CASE UPPER(TRIM(ui.gender))
    WHEN 'M' THEN 'Male' WHEN 'MALE' THEN 'Male'
    WHEN 'F' THEN 'Female' WHEN 'FEMALE' THEN 'Female'
    WHEN 'O' THEN 'Other' WHEN 'OTHER' THEN 'Other'
    ELSE NULLIF(INITCAP(TRIM(ui.gender)), '') END AS gender,
  CASE WHEN ui.dob ~ '^\\d{4}-\\d{2}-\\d{2}' THEN LEFT(ui.dob, 10)::date END AS date_of_birth,
  NULLIF(INITCAP(REPLACE(TRIM(j.employment_time_type), '_', ' ')), '') AS time_type,
  NULLIF(TRIM(loc.state), '') AS state,
  NULLIF(TRIM(pan."verificationID"), '') AS pan_number,
  xr.last_working_day AS exit_date
FROM "user" u
LEFT JOIN user_info ui ON ui.user_id = u.user_id AND ui.deleted_at IS NULL
LEFT JOIN (
  SELECT DISTINCT ON (jd.user_id) jd.user_id, jd.employment_time_type, jd.work_location_id
  FROM job_details jd
  WHERE jd.user_id IN (${COMPANY_USERS}) AND jd.deleted_at IS NULL
  ORDER BY jd.user_id, jd.updated_at DESC
) j ON j.user_id = u.user_id
LEFT JOIN hrms_address loc ON loc.id = j.work_location_id
LEFT JOIN (
  SELECT DISTINCT ON (v.user_id) v.user_id, v."verificationID"
  FROM user_verified_data v
  WHERE v.user_id IN (${COMPANY_USERS}) AND v.deleted_at IS NULL AND v.verification_type = 'PAN_CARD'
  ORDER BY v.user_id, v.updated_at DESC
) pan ON pan.user_id = u.user_id
LEFT JOIN (
  SELECT DISTINCT ON (x.employee_id) x.employee_id, x.last_working_day
  FROM employee_exit_request x
  WHERE x.employee_id IN (${COMPANY_USERS}) AND x.deleted_at IS NULL
    AND x.status IN ('APPROVED', 'EXITED')
  ORDER BY x.employee_id, x.updated_at DESC
) xr ON xr.employee_id = u.user_id
WHERE u.company_id = $1::uuid AND u.deleted_at IS NULL`;

/** Per user: salary payment mode and bank account, UAN, PF and ESI numbers. */
export const FIN_CTE = `SELECT u.user_id,
  INITCAP(REPLACE(NULLIF(TRIM(bd.payment_mode), ''), '_', ' ')) AS payment_mode,
  NULLIF(TRIM(bd.bank_name), '') AS bank_name,
  NULLIF(TRIM(bd.account_number), '') AS account_number,
  NULLIF(TRIM(bd.ifsc_code), '') AS ifsc_code,
  NULLIF(TRIM(st.uan), '') AS uan,
  NULLIF(TRIM(st.pf_number), '') AS pf_number,
  NULLIF(TRIM(st.esi_number), '') AS esi_number
FROM "user" u
LEFT JOIN (
  SELECT DISTINCT ON (b.user_id) b.*
  FROM "bank-details" b
  WHERE b.user_id IN (${COMPANY_USERS}) AND b.deleted_at IS NULL
  ORDER BY b.user_id, b.updated_at DESC
) bd ON bd.user_id = u.user_id
LEFT JOIN (
  SELECT DISTINCT ON (p.user_id) p.*
  FROM user_payroll p
  WHERE p.user_id IN (${COMPANY_USERS}) AND p.deleted_at IS NULL
  ORDER BY p.user_id, p.updated_at DESC
) st ON st.user_id = u.user_id
WHERE u.company_id = $1::uuid AND u.deleted_at IS NULL`;

const escapeLike = (value: string) => value.replace(/[\\%_]/g, (ch) => `\\${ch}`);

function selectExpression(column: RunStaticColumn): string {
  if (column.kind === 'date') return `to_char(${column.sql}, 'YYYY-MM-DD')`;
  return column.sql!;
}

/** The column as the user sees it, for "contains" column filters. */
function displayExpression(column: RunStaticColumn): string {
  if (column.kind === 'date')
    return `CONCAT_WS(' ', to_char(${column.sql}, 'YYYY-MM-DD'), to_char(${column.sql}, 'DD Mon YYYY'))`;
  const text = `(${column.sql})::text`;
  return column.fallback
    ? `COALESCE(NULLIF(${text}, ''), '${column.fallback}')`
    : `COALESCE(${text}, '')`;
}

/**
 * Builds the rows query (optionally paginated) and its count query. `$1` is
 * the company id and `$2` the report time zone; every filter value is bound.
 * Summary reports read every source row (their rows are built afterwards).
 */
export function buildRunQuery(
  definition: PayrollRunReportDefinition,
  companyId: string,
  filters: ParsedRunFilters,
  page?: { limit: number; offset: number },
): BuiltRunQuery {
  const binder = new ParamBinder();
  const bind = (value: unknown) => binder.bind(value);
  bind(companyId); // $1
  bind(reportTimeZone()); // $2

  const payGroupMatch = (expr: string) => {
    const conditions: string[] = [];
    if (filters.pay_group_ids.length)
      conditions.push(`${expr} = ANY(${bind(filters.pay_group_ids)}::text[])`);
    if (filters.country)
      conditions.push(
        `${expr} IN (SELECT payroll_pay_group_id::text FROM payroll_pay_group
          WHERE organization_id = $1::uuid AND deleted_at IS NULL AND UPPER(country_code) = ${bind(filters.country)})`,
      );
    return conditions.length ? conditions.join(' AND ') : 'TRUE';
  };
  const periodCondition = (periods: number[] | { from: number; to: number }) =>
    Array.isArray(periods)
      ? `= ANY(${bind(periods)}::int[])`
      : `BETWEEN ${bind(periods.from)} AND ${bind(periods.to)}`;

  const calcs = (periods: number[] | { from: number; to: number }, extraWhere?: string) =>
    `SELECT DISTINCT ON (c.employee_id, c.pay_group_id, c.payroll_year, c.payroll_month,
    COALESCE(c.payroll_run_id::text, c.payroll_type))
  c.employee_id AS user_id, c.pay_group_id::text AS pay_group_id,
  c.payroll_employee_calculation_id::text AS calc_id,
  c.payroll_year, c.payroll_month, c.payroll_year * 12 + c.payroll_month - 1 AS period,
  c.run_start_date, c.run_end_date, c.payroll_type, r.run_type,
  c.gross_earnings, c.total_deductions, c.net_pay, c.employer_contributions,
  c.component_breakup, c.calculation_json
FROM payroll_employee_calculations c
LEFT JOIN payroll_run r ON r.payroll_run_id = c.payroll_run_id AND r.deleted_at IS NULL
WHERE c.organization_id = $1::uuid AND c.deleted_at IS NULL AND c.status = 'FINALIZED'
  AND COALESCE(r.status, '') <> 'CANCELLED'
  AND c.payroll_year * 12 + c.payroll_month - 1 ${periodCondition(periods)}
  AND ${payGroupMatch('c.pay_group_id::text')}${extraWhere ? `\n  AND ${extraWhere}` : ''}
ORDER BY c.employee_id, c.pay_group_id, c.payroll_year, c.payroll_month,
  COALESCE(c.payroll_run_id::text, c.payroll_type), c.created_at DESC`;

  const statusCalcs = (periods: number[]) =>
    `SELECT DISTINCT ON (c.employee_id, c.payroll_year, c.payroll_month)
  c.employee_id AS user_id, c.pay_group_id::text AS pay_group_id, c.status,
  COALESCE(NULLIF(TRIM(c.calculation_json ->> 'error_message'), ''),
           NULLIF(TRIM(c.calculation_json ->> 'reason'), '')) AS reason_raw
FROM payroll_employee_calculations c
LEFT JOIN payroll_run r ON r.payroll_run_id = c.payroll_run_id AND r.deleted_at IS NULL
WHERE c.organization_id = $1::uuid AND c.deleted_at IS NULL
  AND COALESCE(r.run_type, 'REGULAR') <> 'OFF_CYCLE' AND COALESCE(r.status, '') <> 'CANCELLED'
  AND c.payroll_year * 12 + c.payroll_month - 1 ${periodCondition(periods)}
ORDER BY c.employee_id, c.payroll_year, c.payroll_month, c.created_at DESC`;

  const source = definition.source({ bind, filters, calcs, statusCalcs, payGroupMatch });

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
  if (!definition.summarise) {
    if (filters.search) {
      const pattern = bind(`%${escapeLike(filters.search)}%`);
      where.push(`(e.employee_number ILIKE ${pattern} OR e.employee_name ILIKE ${pattern})`);
    }
    const byKey = new Map(runStaticColumns(definition).map((column) => [column.key, column]));
    for (const { key, text } of filters.column_filters) {
      const pattern = bind(`%${escapeLike(text)}%`);
      where.push(`${displayExpression(byKey.get(key)!)} ILIKE ${pattern}`);
    }
  }

  // The count query must not carry the paging parameters.
  const countParams = [...binder.params];
  const ctes = [`e AS (\n${EMPLOYEE_CTE}\n)`, `ex AS (\n${EXTRA_CTE}\n)`];
  if (definition.financial) ctes.push(`fin AS (\n${FIN_CTE}\n)`);
  ctes.push(`src AS (\n${source}\n)`);
  const cte = `WITH ${ctes.join(',\n')}`;
  const body = `FROM src
JOIN e ON e.user_id = src.user_id
LEFT JOIN ex ON ex.user_id = src.user_id
LEFT JOIN payroll_pay_group rpg ON rpg.payroll_pay_group_id::text = src.pay_group_id
  AND rpg.organization_id = $1::uuid
LEFT JOIN legal_entity le ON le.legal_entity_id = rpg.legal_entity_id${
    definition.financial ? '\nLEFT JOIN fin ON fin.user_id = src.user_id' : ''
  }${where.length ? `\nWHERE ${where.join('\n  AND ')}` : ''}`;

  const selected = runStaticColumns(definition)
    .filter((column) => column.sql)
    .map((column) => `${selectExpression(column)} AS "${column.key}"`);
  selected.push(
    'to_jsonb(src) AS "__src"',
    `to_char(e.date_of_joining, 'YYYY-MM-DD') AS "__joined"`,
    `to_char(ex.exit_date, 'YYYY-MM-DD') AS "__exited"`,
  );
  let rows = `${cte}\nSELECT ${selected.join(',\n  ')}\n${body}\nORDER BY ${definition.orderBy}`;
  if (page) rows += `\nLIMIT ${bind(page.limit)} OFFSET ${bind(page.offset)}`;

  return {
    rows: { sql: rows, params: binder.params },
    count: { sql: `${cte}\nSELECT COUNT(*)::int AS total ${body}`, params: countParams },
    counts: definition.countBy
      ? {
          sql: `${cte}\nSELECT ${definition.countBy} AS bucket, COUNT(*)::int AS total ${body}\nGROUP BY 1`,
          params: countParams,
        }
      : undefined,
  };
}

// --- Columns ----------------------------------------------------------------------------

export interface RunOutputColumn {
  key: string;
  label: string;
  kind: RunColumnKind;
  hidden?: boolean;
}

const hasComponents = (definition: PayrollRunReportDefinition) =>
  definition.columns.some(isComponentSlot);

const MONTH_KEYS = MONTHS.map((month) => month.toLowerCase());

/**
 * The months of the From / To range as YTD column keys and headings
 * ("jan_2026", "jan 2026"). Without filters (the columns endpoint), the
 * current financial year as an example.
 */
export function rangeMonths(filters?: Pick<ParsedRunFilters, 'from' | 'to'>) {
  let from = filters?.from;
  let to = filters?.to;
  if (!from || !to) {
    const fy = financialYearRange(financialYearOf(todayIn(reportTimeZone())));
    from = { year: Number(fy.from.slice(0, 4)), month: 4 };
    to = { year: Number(fy.to.slice(0, 4)), month: 3 };
  }
  const months: { key: string; label: string; period: RunPeriod; index: number }[] = [];
  for (let index = periodIndex(from); index <= periodIndex(to); index++) {
    const period = { year: Math.floor(index / 12), month: (index % 12) + 1 };
    const name = MONTH_KEYS[period.month - 1];
    months.push({ key: `${name}_${period.year}`, label: `${name} ${period.year}`, period, index });
  }
  return months;
}

/** A per-month column key of a report with month columns (any year). */
const isMonthKey = (definition: PayrollRunReportDefinition, key: string) =>
  definition.columns.some(
    (entry) =>
      isMonthSlot(entry) &&
      entry.months.some(({ suffix }) =>
        new RegExp(`^(${MONTH_KEYS.join('|')})_\\d{4}${suffix}$`).test(key),
      ),
  );

const isComponentKey = (definition: PayrollRunReportDefinition, key: string) =>
  hasComponents(definition) &&
  key.startsWith(COMPONENT_PREFIX) &&
  key.length > COMPONENT_PREFIX.length;

/** Earning components of the company, the ones payroll run reports show as columns. */
export const earningComponents = (components: readonly PayrollComponentColumn[]) =>
  components.filter((component) => component.earning);

/**
 * Every column the report can show for the company, in default order (hidden
 * ones flagged), with headings for the filters when given (e.g. "Mar 2026").
 */
export function availableRunColumns(
  definition: PayrollRunReportDefinition,
  components: readonly PayrollComponentColumn[],
  filters?: ParsedRunFilters,
): RunOutputColumn[] {
  return definition.columns.flatMap((entry): RunOutputColumn[] => {
    if (isComponentSlot(entry))
      return earningComponents(components).map(({ key, label }) => ({
        key,
        label,
        kind: 'money',
      }));
    if (isMonthSlot(entry))
      return rangeMonths(filters).flatMap((month) =>
        entry.months.map(({ suffix, label }) => ({
          key: `${month.key}${suffix}`,
          label: `${month.label}${label}`,
          kind: 'money' as const,
        })),
      );
    if (entry.detailOf) return [];
    return [
      {
        key: entry.key,
        label: filters && entry.labelFor ? entry.labelFor(filters) : entry.label,
        kind: entry.kind,
        hidden: entry.hidden,
      },
    ];
  });
}

/**
 * Validates a chosen column list (keys, in display order). Component keys pass
 * when the report shows components; they are matched to the company's when the
 * report runs. Empty or undefined means the default visible columns.
 */
export function resolveRunColumnKeys(
  definition: PayrollRunReportDefinition,
  keys: readonly string[] | undefined,
): string[] {
  if (!keys?.length) return [];
  const standard = runStaticColumns(definition)
    .filter((column) => !column.detailOf)
    .map((column) => column.key);
  const unique = [...new Set(keys.map((key) => key.trim()).filter(Boolean))];
  const unknown = unique.filter(
    (key) =>
      !standard.includes(key) && !isComponentKey(definition, key) && !isMonthKey(definition, key),
  );
  if (unknown.length)
    throw new BadRequestException(
      `Unknown column(s) for ${definition.title}: ${unknown.join(', ')}. See GET …/${definition.type}/columns.`,
    );
  return unique;
}

/** The columns a run or file shows: the chosen keys (or every visible column). */
export function outputRunColumns(
  definition: PayrollRunReportDefinition,
  chosen: readonly string[] | undefined,
  components: readonly PayrollComponentColumn[],
  filters?: ParsedRunFilters,
): RunOutputColumn[] {
  const all = availableRunColumns(definition, components, filters);
  if (!chosen?.length) return all.filter((column) => !column.hidden);
  const byKey = new Map(all.map((column) => [column.key, column]));
  return chosen.flatMap((key) => {
    const column = byKey.get(key);
    return column ? [column] : [];
  });
}

// --- Rows ---------------------------------------------------------------------------------

const isEmpty = (value: unknown) =>
  value === null || value === undefined || (typeof value === 'string' && value.trim() === '');

function normalise(column: Pick<RunStaticColumn, 'kind' | 'fallback'>, value: unknown) {
  switch (column.kind) {
    case 'date':
      return isEmpty(value) ? null : String(value as string).slice(0, 10);
    case 'money':
    case 'number':
    case 'percent': {
      if (isEmpty(value)) return null;
      const n = Number(value);
      return Number.isFinite(n) ? round2(n) : null;
    }
    default:
      return isEmpty(value)
        ? (column.fallback ?? '')
        : typeof value === 'string' || typeof value === 'number'
          ? String(value)
          : JSON.stringify(value);
  }
}

/** What computed columns and summaries see for one SQL row. */
export function runRowData(
  raw: Record<string, unknown>,
  components: readonly PayrollComponentColumn[],
  filters: ParsedRunFilters,
): RunRowData {
  const src = (raw.__src ?? {}) as Record<string, unknown>;
  const earning = earningComponents(components);
  const text = (value: unknown) => (typeof value === 'string' && value ? value : null);
  const months = new Map<number, RunAmounts>();
  const calcs = Array.isArray(src.calcs) ? (src.calcs as { period?: unknown }[]) : [];
  return {
    src,
    joined: text(raw.__joined),
    exited: text(raw.__exited),
    a: sumCalculations(src.calcs, earning),
    b: sumCalculations(src.calcs_two, earning),
    filters,
    inMonth: (period) => {
      const index = periodIndex(period);
      if (!months.has(index))
        months.set(
          index,
          sumCalculations(
            calcs.filter((calc) => Number(calc?.period) === index),
            earning,
          ),
        );
      return months.get(index)!;
    },
  };
}

/** Every value of a report row (static and component keys), normalised. */
export function runRowValues(
  definition: PayrollRunReportDefinition,
  raw: Record<string, unknown>,
  components: readonly PayrollComponentColumn[],
  filters: ParsedRunFilters,
): PayrollRunRow {
  const data = runRowData(raw, components, filters);
  const row: PayrollRunRow = {};
  for (const column of runStaticColumns(definition)) {
    let value = column.value ? column.value(data) : raw[column.key];
    if (column.format) value = column.format(value);
    row[column.key] = normalise(column, value);
  }
  if (hasComponents(definition))
    for (const component of earningComponents(components))
      row[component.key] = round2(data.a.components.get(component.key) ?? 0);
  for (const entry of definition.columns)
    if (isMonthSlot(entry))
      for (const month of rangeMonths(filters))
        for (const { suffix, value } of entry.months)
          row[`${month.key}${suffix}`] = round2(value(data.inMonth(month.period)));
  return row;
}

/** Rows of a summary report from every source row, filtered by search and column filters. */
export function summaryRows(
  definition: PayrollRunReportDefinition,
  raws: Record<string, unknown>[],
  ctx: RunSummaryContext,
): PayrollRunRow[] {
  const data = raws.map((raw) => runRowData(raw, ctx.components, ctx.filters));
  const columns = runStaticColumns(definition);
  const rows = definition.summarise!(data, ctx).map((built) => {
    const row: PayrollRunRow = {};
    for (const column of columns) row[column.key] = normalise(column, built[column.key]);
    return row;
  });
  const textKeys = columns.filter((c) => c.kind === 'text').map((c) => c.key);
  const contains = (value: string | number | null | undefined, needle: string) =>
    String(value ?? '')
      .toLowerCase()
      .includes(needle.toLowerCase());
  return rows.filter(
    (row) =>
      (!ctx.filters.search || textKeys.some((key) => contains(row[key], ctx.filters.search!))) &&
      ctx.filters.column_filters.every(({ key, text }) => contains(row[key], text)),
  );
}

/** API row: the output columns' values; employee_user_id follows employee_name. */
export function toRunJsonRow(
  definition: PayrollRunReportDefinition,
  values: PayrollRunRow,
  columns: readonly RunOutputColumn[],
): PayrollRunRow {
  const details = runStaticColumns(definition).filter((column) => column.detailOf);
  const picked: PayrollRunRow = {};
  for (const { key } of columns) {
    picked[key] = values[key] ?? null;
    for (const detail of details.filter((column) => column.detailOf === key))
      picked[detail.key] = values[detail.key] ?? null;
  }
  return picked;
}

/** File row: column headings with display values ("16 Dec 2026" dates). */
export function toRunFileRow(
  values: PayrollRunRow,
  columns: readonly RunOutputColumn[],
): Record<string, unknown> {
  const row: Record<string, unknown> = {};
  for (const { key, label, kind } of columns) {
    const value = values[key] ?? null;
    row[label] = kind === 'date' ? displayDate(value as string | null) : (value ?? '');
  }
  return row;
}

export { periodLabel };
