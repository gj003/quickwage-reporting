import { BadRequestException } from '@nestjs/common';
import { ParamBinder } from '../employee/employee-query-base.js';
import { RELIEVED_SQL } from '../assets/asset-report.query';
import { columnKey } from '../platform/report-provider.registry';
import { displayDate, reportTimeZone, shiftDate, todayIn } from '../helpdesk/helpdesk-report.query';
import {
  PayrollAmountFrequency,
  PayrollDatePreset,
  type PayrollReportFilterKey,
  type PayrollReportFiltersDTO,
} from './dto/payroll-report.dto';
import {
  isDynamicSlot,
  type BuiltPayrollReportQuery,
  type ParsedPayrollReportFilters,
  type PayrollBonusColumn,
  type PayrollComponentColumn,
  type PayrollDynamicGroup,
  type PayrollOutputColumn,
  type PayrollReportDefinition,
  type PayrollReportRow,
  type PayrollRowContext,
  type PayrollStaticColumn,
} from './dto/payroll-report-definition.dto';
import { normaliseRemuneration, staticColumns } from './payroll-report.definitions';

/** JSON previews are capped; full data is available through exports. */
export const PAYROLL_REPORT_MAX_PAGE_SIZE = 500;

/** Column key prefixes of the company's salary components and bonus types. */
export const COMPONENT_PREFIX = 'comp_';
export const BONUS_PREFIX = 'bonus_';
const BREAKUP_ALIAS = '__breakup';
const BONUSES_ALIAS = '__bonuses';
const PAY_GROUP_ALIAS = '__pay_group_id';
const MAX_COLUMN_FILTER_LENGTH = 100;

/** Which request property belongs to which filter key. */
const FILTER_FIELDS: Record<keyof PayrollReportFiltersDTO, PayrollReportFilterKey> = {
  country: 'country',
  currency: 'currency',
  pay_group_ids: 'pay_group_ids',
  date_preset: 'date_range',
  from_date: 'date_range',
  to_date: 'date_range',
  financial_year: 'financial_year',
  remuneration_type: 'remuneration_type',
  frequency: 'frequency',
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
const REQUIRED_LABELS: Partial<Record<PayrollReportFilterKey, string>> = {
  pay_group_ids: 'Pay Group',
  date_range: 'Date Range',
  financial_year: 'Financial Year',
  remuneration_type: 'Remuneration Type',
  frequency: 'Frequency',
};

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

/** Last N days before today (Keka: on 21 Dec, Last 30 days is 21 Nov - 20 Dec). */
export function datePresetRange(preset: PayrollDatePreset, today: string) {
  const days = { LAST_7_DAYS: 7, LAST_14_DAYS: 14, LAST_30_DAYS: 30 }[
    preset as Exclude<PayrollDatePreset, 'CUSTOM'>
  ];
  return days
    ? { from: shiftDate(today, { days: -days }), to: shiftDate(today, { days: -1 }) }
    : undefined;
}

/** "2027-2028" -> 1 Apr 2027 to 31 Mar 2028. */
export function financialYearRange(value: string) {
  const start = Number(value.slice(0, 4));
  return { from: `${start}-04-01`, to: `${start + 1}-03-31` };
}

/** The financial year (April to March) containing a date, as "2027-2028". */
export function financialYearOf(date: string): string {
  const [year, month] = date.split('-').map(Number);
  const start = month < 4 ? year - 1 : year;
  return `${start}-${start + 1}`;
}

/** Columns that "contains" column filters can use: shown, stored in SQL (not computed). */
const filterableColumns = (definition: PayrollReportDefinition) =>
  staticColumns(definition).filter((column) => !column.detailOf && !column.computed);

function assertColumnFilters(
  definition: PayrollReportDefinition,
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
 * Validates that only this report's filters are used and its required filters
 * are set, resolves date presets (in the report time zone) and normalises the
 * CSV values.
 */
export function parsePayrollReportFilters(
  definition: PayrollReportDefinition,
  dto: PayrollReportFiltersDTO,
  today = todayIn(reportTimeZone()),
): ParsedPayrollReportFilters {
  const unsupported = (Object.keys(FILTER_FIELDS) as (keyof PayrollReportFiltersDTO)[]).filter(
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

  const parsed: ParsedPayrollReportFilters = {
    country: dto.country?.toUpperCase(),
    currency: dto.currency?.toUpperCase(),
    pay_group_ids: csv(dto.pay_group_ids).map((id) => id.toLowerCase()),
    from_date: range.from,
    to_date: range.to,
    financial_year_from: fy?.from,
    financial_year_to: fy?.to,
    remuneration_types: csv(dto.remuneration_type),
    frequency: dto.frequency,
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
    switch (key) {
      case 'pay_group_ids':
        return !parsed.pay_group_ids.length;
      case 'date_range':
        return !parsed.from_date || !parsed.to_date;
      case 'financial_year':
        return !parsed.financial_year_from;
      case 'remuneration_type':
        return !parsed.remuneration_types.length;
      case 'frequency':
        return !parsed.frequency;
      default:
        return false;
    }
  });
  if (missing.length)
    throw new BadRequestException(
      `Please select ${missing.map((key) => REQUIRED_LABELS[key] ?? key).join(', ')} and click run to view the report.`,
    );
  return parsed;
}

/** The validated filters as stored on a view/schedule/export (only the ones provided). */
export function filtersForStorage(dto: PayrollReportFiltersDTO): Record<string, unknown> {
  return Object.fromEntries(
    (Object.keys(FILTER_FIELDS) as (keyof PayrollReportFiltersDTO)[])
      .filter((field) => isProvided(dto[field]))
      .map((field) => [field, dto[field]]),
  );
}

// --- SQL ----------------------------------------------------------------------

/**
 * One row per (not deleted) user of the company ($1) with job, org and payroll
 * details; `$2` = report time zone (employment status). Job details and the
 * payroll record are the latest per user, so duplicates never multiply rows.
 */
export const EMPLOYEE_CTE = `SELECT u.user_id,
  u.emp_id AS employee_number,
  NULLIF(TRIM(CONCAT_WS(' ', ui.first_name, ui.last_name)), '') AS employee_name,
  j.date_of_joining,
  CASE WHEN ${RELIEVED_SQL} THEN 'RELIEVED' ELSE 'WORKING' END AS employment_bucket,
  NULLIF(INITCAP(REPLACE(TRIM(j.employment_type), '_', ' ')), '') AS worker_type,
  des.id::text AS job_title_id,
  COALESCE(NULLIF(TRIM(des.name), ''), NULLIF(TRIM(j.secondary_job_title), '')) AS job_title,
  d.id::text AS department_id,
  d.name AS department,
  bu.id::text AS business_unit_id,
  bu.name AS business_unit,
  loc.id::text AS location_id,
  COALESCE(NULLIF(TRIM(loc.title), ''), NULLIF(TRIM(loc.city), '')) AS location,
  COALESCE(cc.id::text, NULLIF(TRIM(j.cost_center), '')) AS cost_center_id,
  COALESCE(cc.name, NULLIF(TRIM(j.cost_center), '')) AS cost_center,
  pg.payroll_pay_group_id::text AS pay_group_id,
  pg.pay_group_name AS pay_group,
  NULLIF(TRIM(up.remuneration_type), '') AS remuneration_type,
  up.annual_salary,
  up.effective_from AS payroll_effective_from,
  up.updated_at AS payroll_updated_at
FROM "user" u
LEFT JOIN user_info ui ON ui.user_id = u.user_id AND ui.deleted_at IS NULL
LEFT JOIN (
  SELECT DISTINCT ON (jd.user_id) jd.*
  FROM job_details jd
  WHERE jd.user_id IN (SELECT ju.user_id FROM "user" ju WHERE ju.company_id = $1::uuid)
    AND jd.deleted_at IS NULL
  ORDER BY jd.user_id, jd.updated_at DESC
) j ON j.user_id = u.user_id
LEFT JOIN designations des ON des.id = j.designation_id
LEFT JOIN departments d ON d.id = j.department_id
LEFT JOIN business_units bu ON bu.id = j.business_unit_id
LEFT JOIN hrms_address loc ON loc.id = j.work_location_id
LEFT JOIN cost_centers cc ON cc.company_id = u.company_id AND cc.deleted_at IS NULL
  AND cc.id::text = COALESCE(NULLIF(TRIM(j.cost_center), ''), d.cost_center_id::text)
LEFT JOIN (
  SELECT DISTINCT ON (p.user_id) p.*
  FROM user_payroll p
  WHERE p.user_id IN (SELECT pu.user_id FROM "user" pu WHERE pu.company_id = $1::uuid)
    AND p.deleted_at IS NULL
  ORDER BY p.user_id, p.updated_at DESC
) up ON up.user_id = u.user_id
LEFT JOIN payroll_pay_group pg ON pg.payroll_pay_group_id = up.payroll_pay_group_id
  AND pg.organization_id = u.company_id AND pg.deleted_at IS NULL
WHERE u.company_id = $1::uuid AND u.deleted_at IS NULL`;

const escapeLike = (value: string) => value.replace(/[\\%_]/g, (ch) => `\\${ch}`);

function selectExpression(column: PayrollStaticColumn): string {
  if (column.kind === 'date') return `to_char(${column.sql}, 'YYYY-MM-DD')`;
  if (column.kind === 'datetime')
    return `to_char((${column.sql}) AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')`;
  return column.sql;
}

/** The column as the user sees it, for "contains" column filters (ISO and "16 Dec 2026" dates). */
function displayExpression(column: PayrollStaticColumn): string {
  if (column.kind === 'date')
    return `CONCAT_WS(' ', to_char(${column.sql}, 'YYYY-MM-DD'), to_char(${column.sql}, 'DD Mon YYYY'))`;
  if (column.kind === 'datetime')
    return `to_char((${column.sql}) AT TIME ZONE 'UTC', 'YYYY-MM-DD DD Mon YYYY HH24:MI')`;
  const text = `(${column.sql})::text`;
  return column.fallback
    ? `COALESCE(NULLIF(${text}, ''), '${column.fallback}')`
    : `COALESCE(${text}, '')`;
}

/**
 * Builds the rows query (optionally paginated) and its count query. `$1` is
 * the company id and `$2` the report time zone; every filter value is bound.
 */
export function buildPayrollReportQuery(
  definition: PayrollReportDefinition,
  companyId: string,
  filters: ParsedPayrollReportFilters,
  page?: { limit: number; offset: number },
): BuiltPayrollReportQuery {
  const binder = new ParamBinder();
  const company = binder.bind(companyId); // $1
  binder.bind(reportTimeZone()); // $2
  const where: string[] = [...(definition.where ?? [])];
  const anyOf = (sql: string, values: string[]) => {
    if (values.length) where.push(`${sql} = ANY(${binder.bind(values)}::text[])`);
  };
  const payGroup = definition.payGroupSql ?? 'e.pay_group_id';

  anyOf(payGroup, filters.pay_group_ids);
  if (filters.country)
    where.push(
      `${payGroup} IN (SELECT payroll_pay_group_id::text FROM payroll_pay_group
        WHERE organization_id = ${company}::uuid AND deleted_at IS NULL
          AND UPPER(country_code) = ${binder.bind(filters.country)})`,
    );
  if (filters.currency)
    where.push(
      `${payGroup} IN (SELECT payroll_pay_group_id::text FROM payroll_pay_group
        WHERE organization_id = ${company}::uuid AND deleted_at IS NULL
          AND UPPER(currency_code) = ${binder.bind(filters.currency)})`,
    );
  if (definition.dateSql) {
    if (filters.from_date)
      where.push(`${definition.dateSql} >= ${binder.bind(filters.from_date)}::date`);
    if (filters.to_date)
      where.push(`${definition.dateSql} <= ${binder.bind(filters.to_date)}::date`);
  }
  if (definition.financialYearSql && filters.financial_year_from && filters.financial_year_to)
    where.push(
      `${definition.financialYearSql} BETWEEN ${binder.bind(filters.financial_year_from)}::date AND ${binder.bind(filters.financial_year_to)}::date`,
    );
  anyOf(
    definition.remunerationSql ?? normaliseRemuneration('e.remuneration_type'),
    filters.remuneration_types,
  );
  anyOf('e.employment_bucket', filters.employment_statuses);
  anyOf('e.job_title_id', filters.job_title_ids);
  anyOf('e.cost_center_id', filters.cost_center_ids);
  anyOf('e.business_unit_id', filters.business_unit_ids);
  anyOf('e.department_id', filters.department_ids);
  anyOf('e.location_id', filters.location_ids);
  if (filters.search) {
    const pattern = binder.bind(`%${escapeLike(filters.search)}%`);
    where.push(`(e.employee_number ILIKE ${pattern} OR e.employee_name ILIKE ${pattern})`);
  }
  const byKey = new Map(staticColumns(definition).map((column) => [column.key, column]));
  for (const { key, text } of filters.column_filters) {
    const pattern = binder.bind(`%${escapeLike(text)}%`);
    where.push(`${displayExpression(byKey.get(key)!)} ILIKE ${pattern}`);
  }

  // The count query must not carry the paging parameters.
  const countParams = [...binder.params];
  const cte = `WITH e AS (\n${EMPLOYEE_CTE}\n),\nsrc AS (\n${definition.source}\n)`;
  const body = `FROM src\nJOIN e ON e.user_id = src.user_id${where.length ? `\nWHERE ${where.join('\n  AND ')}` : ''}`;

  const selected = staticColumns(definition).map(
    (column) => `${selectExpression(column)} AS "${column.key}"`,
  );
  selected.push(
    `${definition.breakupSql ?? 'NULL::jsonb'} AS "${BREAKUP_ALIAS}"`,
    `${definition.bonusesSql ?? 'NULL::jsonb'} AS "${BONUSES_ALIAS}"`,
    `${payGroup} AS "${PAY_GROUP_ALIAS}"`,
  );
  let rows = `${cte}\nSELECT ${selected.join(',\n  ')}\n${body}\nORDER BY ${definition.orderBy}`;
  if (page) rows += `\nLIMIT ${binder.bind(page.limit)} OFFSET ${binder.bind(page.offset)}`;

  return {
    rows: { sql: rows, params: binder.params },
    count: { sql: `${cte}\nSELECT COUNT(*)::int AS total ${body}`, params: countParams },
  };
}

// --- Company columns (salary components, bonus types) ---------------------------

/** "Special Allowance" / "special-allowance" -> SPECIAL_ALLOWANCE (as HRMS matches components). */
export const normaliseCode = (value: unknown): string =>
  (typeof value === 'string' || typeof value === 'number' ? String(value) : '')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');

const EARNING_CATEGORIES = new Set(['EARNING', 'ALLOWANCE', 'BONUS', 'ADHOC_ALLOWANCE']);
const DEDUCTION_TYPES = new Set(['DEDUCTION', 'ADHOC_DEDUCTION', 'TAX', 'LOAN_REPAYMENT']);

/** Salary components of the company as columns, in pay group display order. */
export function componentColumns(
  rows: readonly {
    component_code: string;
    component_name: string;
    component_category: string | null;
    component_type: string | null;
    outside: boolean | null;
  }[],
): PayrollComponentColumn[] {
  const byKey = new Map<string, PayrollComponentColumn>();
  for (const row of rows) {
    const code = normaliseCode(row.component_code) || normaliseCode(row.component_name);
    if (!code) continue;
    const key = `${COMPONENT_PREFIX}${code.toLowerCase()}`;
    if (byKey.has(key)) continue;
    const category = normaliseCode(row.component_category);
    const type = normaliseCode(row.component_type);
    const deduction = category === 'DEDUCTION' || DEDUCTION_TYPES.has(type);
    byKey.set(key, {
      key,
      label: row.component_name?.trim() || row.component_code,
      code,
      nameCode: normaliseCode(row.component_name),
      earning: !deduction && type !== 'CONTRIBUTION' && EARNING_CATEGORIES.has(category),
      deduction,
      outside: !!row.outside,
    });
  }
  return [...byKey.values()];
}

/** Bonus types of the company as columns (deduplicated by key). */
export function bonusColumns(types: readonly string[]): PayrollBonusColumn[] {
  const byKey = new Map<string, PayrollBonusColumn>();
  for (const type of types) {
    const label = type?.trim();
    const slug = label ? columnKey(label) : '';
    if (!slug) continue;
    const key = `${BONUS_PREFIX}${slug}`;
    if (!byKey.has(key)) byKey.set(key, { key, label, type });
  }
  return [...byKey.values()];
}

const dynamicGroups = (definition: PayrollReportDefinition): Set<PayrollDynamicGroup> =>
  new Set(definition.columns.filter(isDynamicSlot).map((slot) => slot.dynamic));

const offersComponents = (definition: PayrollReportDefinition) =>
  [...dynamicGroups(definition)].some((group) => group !== 'bonus_types');

const isDynamicKey = (definition: PayrollReportDefinition, key: string) =>
  (offersComponents(definition) &&
    key.startsWith(COMPONENT_PREFIX) &&
    key.length > COMPONENT_PREFIX.length) ||
  (dynamicGroups(definition).has('bonus_types') &&
    key.startsWith(BONUS_PREFIX) &&
    key.length > BONUS_PREFIX.length);

function slotColumns(
  group: PayrollDynamicGroup,
  ctx: Pick<PayrollRowContext, 'components' | 'bonusTypes'>,
): PayrollOutputColumn[] {
  const money = (column: { key: string; label: string }): PayrollOutputColumn => ({
    key: column.key,
    label: column.label,
    kind: 'money',
  });
  switch (group) {
    case 'bonus_types':
      return ctx.bonusTypes.map(money);
    case 'earnings':
      return ctx.components.filter((c) => c.earning).map(money);
    case 'other_components':
      return ctx.components.filter((c) => !c.earning).map(money);
    case 'inside_components':
      return ctx.components.filter((c) => !c.outside).map(money);
    case 'outside_components':
      return ctx.components.filter((c) => c.outside).map(money);
  }
}

/**
 * Every column the report can show for the company, in default order
 * (hidden ones flagged): static columns with the company's components and
 * bonus types in their slots. JSON-only companions are excluded.
 */
export function availableColumns(
  definition: PayrollReportDefinition,
  ctx: Pick<PayrollRowContext, 'components' | 'bonusTypes'>,
): PayrollOutputColumn[] {
  return definition.columns.flatMap((entry) => {
    if (isDynamicSlot(entry)) return slotColumns(entry.dynamic, ctx);
    if (entry.detailOf) return [];
    return [{ key: entry.key, label: entry.label, kind: entry.kind, hidden: entry.hidden }];
  });
}

/**
 * Validates a chosen column list (keys, in display order) against the report.
 * Component / bonus keys pass when the report offers them; they are matched to
 * the company's columns when the report runs. Empty or undefined means the
 * default visible columns.
 */
export function resolveColumnKeys(
  definition: PayrollReportDefinition,
  keys: readonly string[] | undefined,
): string[] {
  const standard = staticColumns(definition)
    .filter((column) => !column.detailOf)
    .map((column) => column.key);
  if (!keys?.length) return [];
  const unique = [...new Set(keys.map((key) => key.trim()).filter(Boolean))];
  const unknown = unique.filter((key) => !standard.includes(key) && !isDynamicKey(definition, key));
  if (unknown.length)
    throw new BadRequestException(
      `Unknown column(s) for ${definition.title}: ${unknown.join(', ')}. See GET /reports/payroll/${definition.type}/columns.`,
    );
  return unique;
}

/**
 * The columns a run or file shows, in order: the chosen keys (or every
 * visible column). Component / bonus keys the company no longer has are
 * dropped (e.g. a component deleted after a view was saved).
 */
export function outputColumns(
  definition: PayrollReportDefinition,
  chosen: readonly string[] | undefined,
  ctx: Pick<PayrollRowContext, 'components' | 'bonusTypes'>,
): PayrollOutputColumn[] {
  const all = availableColumns(definition, ctx);
  if (!chosen?.length) return all.filter((column) => !column.hidden);
  const byKey = new Map(all.map((column) => [column.key, column]));
  return chosen.flatMap((key) => {
    const column = byKey.get(key);
    return column ? [column] : [];
  });
}

// --- Salary breakup ---------------------------------------------------------------

interface BreakupItem {
  codes: string[];
  annual: number;
}

const num = (value: unknown): number | undefined => {
  if (value === null || value === undefined || value === '') return undefined;
  const n = Number(value);
  return Number.isFinite(n) ? n : undefined;
};

/**
 * Items of an HRMS salary breakup (`{ items | components: [...] }`) with
 * yearly amounts. As in HRMS, `amount` and `monthly*` are monthly.
 */
export function breakupItems(breakup: unknown): BreakupItem[] {
  const doc = breakup as { items?: unknown; components?: unknown } | null;
  const raw = doc?.components ?? doc?.items;
  if (!Array.isArray(raw)) return [];
  return raw.flatMap((entry) => {
    if (!entry || typeof entry !== 'object') return [];
    const item = entry as Record<string, unknown>;
    const codes = [
      item.component_code,
      item.componentCode,
      item.code,
      item.componentName,
      item.component_name,
      item.componentTitle,
      item.name,
    ]
      .map(normaliseCode)
      .filter(Boolean);
    const monthly = num(item.monthlyAmount) ?? num(item.monthly_amount) ?? num(item.amount);
    const annual =
      num(item.annualAmount) ??
      num(item.annual_amount) ??
      (monthly === undefined ? undefined : monthly * 12);
    return codes.length && annual !== undefined ? [{ codes, annual }] : [];
  });
}

const matches = (item: BreakupItem, component: PayrollComponentColumn) =>
  item.codes.includes(component.code) ||
  (!!component.nameCode && item.codes.includes(component.nameCode));

const round2 = (value: number) => Math.round(value * 100) / 100;

/** Component amounts and totals of one row (yearly). */
function breakupValues(
  raw: Record<string, unknown>,
  ctx: PayrollRowContext,
): { byKey: Map<string, number>; computed: Record<string, number | null> } {
  const items = breakupItems(raw[BREAKUP_ALIAS]);
  const payGroupId = raw[PAY_GROUP_ALIAS];
  const outside =
    ctx.outsideCodes.get(typeof payGroupId === 'string' ? payGroupId : '') ?? new Set<string>();
  const byKey = new Map<string, number>();
  let earnings = 0;
  let deductions = 0;
  let inside = 0;
  let outsideTotal = 0;
  for (const item of items) {
    const component = ctx.components.find((c) => matches(item, c));
    if (component) byKey.set(component.key, (byKey.get(component.key) ?? 0) + item.annual);
    // Items no company component matches are counted as earnings.
    const deduction = !!component?.deduction;
    if (deduction) deductions += item.annual;
    else if (!component || component.earning) earnings += item.annual;
    if (deduction) continue;
    const isOutside = item.codes.some((code) => outside.has(code));
    if (isOutside) outsideTotal += item.annual;
    else inside += item.annual;
  }
  const has = items.length > 0;
  return {
    byKey,
    computed: {
      earnings_total: has ? earnings : null,
      net_pay: has ? earnings - deductions : null,
      inside_total: has ? inside : null,
      outside_total: has ? outsideTotal : null,
      inside_outside_total: has ? inside + outsideTotal : null,
    },
  };
}

// --- Row shaping ----------------------------------------------------------------

const isEmpty = (value: unknown) =>
  value === null || value === undefined || (typeof value === 'string' && value.trim() === '');

function jsonValue(column: PayrollStaticColumn, value: unknown): string | number | null {
  switch (column.kind) {
    case 'date':
      return isEmpty(value) ? null : String(value as string).slice(0, 10);
    case 'datetime':
      return isEmpty(value) ? null : String(value as string);
    case 'money':
    case 'number':
      return isEmpty(value) ? null : round2(Number(value));
    default:
      return isEmpty(value) ? (column.fallback ?? '') : String(value as string);
  }
}

/** All values of a row (every static, component and bonus key), JSON-normalised. */
function allValues(
  definition: PayrollReportDefinition,
  raw: Record<string, unknown>,
  ctx: PayrollRowContext,
): PayrollReportRow {
  const scale = (value: number | null) =>
    value === null ? null : round2(ctx.monthly ? value / 12 : value);
  const breakup = breakupValues(raw, ctx);
  const row: PayrollReportRow = {};
  for (const column of staticColumns(definition)) {
    if (column.computed === 'frequency') row[column.key] = ctx.monthly ? 'Monthly' : 'Annually';
    else if (column.computed) {
      const value = breakup.computed[column.computed];
      row[column.key] = column.scaled ? scale(value) : value === null ? null : round2(value);
    } else {
      const value = jsonValue(column, raw[column.key]);
      row[column.key] = column.scaled && typeof value === 'number' ? scale(value) : value;
    }
  }
  for (const component of ctx.components) {
    const value = breakup.byKey.get(component.key);
    row[component.key] = value === undefined ? null : scale(value);
  }
  const bonuses = (raw[BONUSES_ALIAS] ?? {}) as Record<string, unknown>;
  for (const bonus of ctx.bonusTypes) {
    const value = num(bonuses[bonus.type]);
    row[bonus.key] = value === undefined ? null : round2(value);
  }
  return row;
}

/**
 * API row: column keys with normalised values. `columns` picks and orders
 * them; JSON-only companions follow the column they belong to.
 */
export function toJsonRow(
  definition: PayrollReportDefinition,
  raw: Record<string, unknown>,
  columns: readonly string[] | undefined,
  ctx: PayrollRowContext,
): PayrollReportRow {
  const all = allValues(definition, raw, ctx);
  const details = staticColumns(definition).filter((column) => column.detailOf);
  const picked: PayrollReportRow = {};
  for (const { key } of outputColumns(definition, columns, ctx)) {
    picked[key] = all[key] ?? null;
    for (const detail of details.filter((column) => column.detailOf === key))
      picked[detail.key] = all[detail.key];
  }
  return picked;
}

/** "2026-12-15T09:30:00.000Z" -> "15 Dec 2026 09:30" (UTC). */
const displayDateTime = (value: string | null) =>
  value ? `${displayDate(value.slice(0, 10))} ${value.slice(11, 16)}`.trim() : '';

/** File row: column labels with display values, every row with the same keys. */
export function toFileRow(
  definition: PayrollReportDefinition,
  raw: Record<string, unknown>,
  columns: readonly string[] | undefined,
  ctx: PayrollRowContext,
): PayrollReportRow {
  const all = allValues(definition, raw, ctx);
  const byKey = new Map(staticColumns(definition).map((column) => [column.key, column]));
  const row: PayrollReportRow = {};
  for (const { key, label, kind } of outputColumns(definition, columns, ctx)) {
    const value = all[key] ?? null;
    if (kind === 'date') row[label] = displayDate(value as string | null);
    else if (kind === 'datetime') row[label] = displayDateTime(value as string | null);
    else if (kind === 'money' || kind === 'number')
      row[label] = value ?? byKey.get(key)?.fallback ?? '';
    else row[label] = value;
  }
  return row;
}

/** The selected frequency: monthly amounts for Current Salary Structure MONTHLY. */
export const isMonthly = (filters: ParsedPayrollReportFilters) =>
  filters.frequency === PayrollAmountFrequency.MONTHLY;
