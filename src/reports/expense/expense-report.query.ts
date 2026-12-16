import { BadRequestException } from '@nestjs/common';
import { DEFAULT_BUSINESS_TIME_ZONE } from 'src/common/utility';
import { ParamBinder } from '../employee/employee-query-base.js';
import {
  ExpensePaymentMode,
  type ExpenseReportFilterKey,
  type ExpenseReportFiltersDTO,
} from './dto/expense-report.dto';
import type {
  BuiltExpenseReportQuery,
  ExpenseReportColumn,
  ExpenseReportDefinition,
  ExpenseReportRow,
  ParsedExpenseReportFilters,
} from './dto/expense-report-definition.dto';

/** JSON previews are capped; full data is available through exports. */
export const EXPENSE_REPORT_MAX_PAGE_SIZE = 500;

/** Calendar dates are taken in this zone (env REPORT_TIME_ZONE, default Asia/Kolkata). */
export const reportTimeZone = (): string =>
  process.env.REPORT_TIME_ZONE || DEFAULT_BUSINESS_TIME_ZONE;

const CUSTOM_FIELDS_ALIAS = '__custom_fields';

/** Which request property belongs to which filter key. */
const FILTER_FIELDS: Record<keyof ExpenseReportFiltersDTO, ExpenseReportFilterKey> = {
  from_date: 'date_range',
  to_date: 'date_range',
  status: 'status',
  payment_mode: 'payment_mode',
  currency: 'currency',
  project_ids: 'project_ids',
  cost_center_ids: 'cost_center_ids',
  business_unit_ids: 'business_unit_ids',
  department_ids: 'department_ids',
  location_ids: 'location_ids',
  legal_entity_ids: 'legal_entity_ids',
  search: 'search',
};

const csv = (value: string | undefined): string[] => [
  ...new Set(
    (value ?? '')
      .split(',')
      .map((v) => v.trim())
      .filter(Boolean),
  ),
];

/**
 * Validates that only this report's filters are used and normalises the CSV
 * values. Format/pagination fields are ignored here.
 */
export function parseExpenseReportFilters(
  definition: ExpenseReportDefinition,
  dto: ExpenseReportFiltersDTO,
): ParsedExpenseReportFilters {
  const unsupported = (Object.keys(FILTER_FIELDS) as (keyof ExpenseReportFiltersDTO)[]).filter(
    (field) =>
      dto[field] !== undefined &&
      dto[field] !== '' &&
      !definition.filters.includes(FILTER_FIELDS[field]),
  );
  if (unsupported.length) {
    throw new BadRequestException(
      `${definition.title} does not support filter(s): ${unsupported.join(', ')}`,
    );
  }

  const statuses = csv(dto.status);
  const allowedStatuses = Object.keys(definition.source.statusCodes ?? {});
  const badStatuses = statuses.filter((status) => !allowedStatuses.includes(status));
  if (badStatuses.length) {
    throw new BadRequestException(
      `status for ${definition.title} must be any of: ${allowedStatuses.join(', ')}`,
    );
  }

  const search = dto.search?.trim();
  return {
    from_date: dto.from_date,
    to_date: dto.to_date,
    statuses,
    payment_modes: csv(dto.payment_mode),
    currencies: csv(dto.currency).map((c) => c.toUpperCase()),
    project_ids: csv(dto.project_ids).map((id) => id.toLowerCase()),
    cost_center_ids: csv(dto.cost_center_ids),
    business_unit_ids: csv(dto.business_unit_ids).map(Number),
    department_ids: csv(dto.department_ids).map(Number),
    location_ids: csv(dto.location_ids).map(Number),
    legal_entity_ids: csv(dto.legal_entity_ids).map((id) => id.toLowerCase()),
    search: search ? search : undefined,
  };
}

/** The validated filters as stored on an export job (only the ones provided). */
export function filtersForStorage(dto: ExpenseReportFiltersDTO): Record<string, unknown> {
  return Object.fromEntries(
    (Object.keys(FILTER_FIELDS) as (keyof ExpenseReportFiltersDTO)[])
      .filter((field) => dto[field] !== undefined && dto[field] !== '')
      .map((field) => [field, dto[field]]),
  );
}

const escapeLike = (value: string) => value.replace(/[\\%_]/g, (ch) => `\\${ch}`);
const isConstant = (sql: string) => /^(NULL|'[^']*')$/i.test(sql.trim());

function selectExpression(column: ExpenseReportColumn, tz: () => string): string | undefined {
  if (!column.sql) return undefined;
  if (column.kind !== 'date' || isConstant(column.sql)) return column.sql;
  const value = column.timestamp ? `(${column.sql}) AT TIME ZONE ${tz()}` : `(${column.sql})`;
  return `to_char(${value}, 'YYYY-MM-DD')`;
}

/**
 * Builds the rows query (optionally paginated) and its count query. `$1` is
 * the company id; every filter value is a bound parameter.
 */
export function buildExpenseReportQuery(
  definition: ExpenseReportDefinition,
  companyId: string,
  filters: ParsedExpenseReportFilters,
  page?: { limit: number; offset: number },
): BuiltExpenseReportQuery {
  const binder = new ParamBinder();
  binder.bind(companyId); // $1, referenced directly by the definitions
  let tzParam: string | undefined;
  const tz = () => (tzParam ??= `${binder.bind(reportTimeZone())}::text`);
  const { source } = definition;
  const where = [...source.where];

  // Built only when used, so the time zone is never bound without a reference.
  const dateExpr = () =>
    source.dateColumnIsTimestamp
      ? `((${source.dateColumn}) AT TIME ZONE ${tz()})::date`
      : `(${source.dateColumn})::date`;
  if (filters.from_date) where.push(`${dateExpr()} >= ${binder.bind(filters.from_date)}::date`);
  if (filters.to_date) where.push(`${dateExpr()} <= ${binder.bind(filters.to_date)}::date`);

  if (filters.statuses.length && source.statusColumn) {
    const codes = filters.statuses.flatMap((status) => source.statusCodes?.[status] ?? []);
    where.push(`${source.statusColumn} = ANY(${binder.bind([...new Set(codes)])}::text[])`);
  }

  if (filters.payment_modes.length && source.paymentModeColumn) {
    const modes = filters.payment_modes.filter((m) => m !== ExpensePaymentMode.NONE);
    const includeNone = filters.payment_modes.includes(ExpensePaymentMode.NONE);
    const conditions: string[] = [];
    if (modes.length)
      conditions.push(`${source.paymentModeColumn} = ANY(${binder.bind(modes)}::text[])`);
    if (includeNone)
      conditions.push(
        `(${source.paymentModeColumn} IS NULL OR ${source.paymentModeColumn} = 'NONE')`,
      );
    where.push(`(${conditions.join(' OR ')})`);
  }

  if (filters.currencies.length && source.currencyColumn)
    where.push(`UPPER(${source.currencyColumn}) = ANY(${binder.bind(filters.currencies)}::text[])`);
  if (filters.project_ids.length && source.projectColumn)
    where.push(`${source.projectColumn} = ANY(${binder.bind(filters.project_ids)}::uuid[])`);
  if (filters.cost_center_ids.length && source.costCenterColumn)
    where.push(`${source.costCenterColumn} = ANY(${binder.bind(filters.cost_center_ids)}::text[])`);

  if (filters.business_unit_ids.length)
    where.push(`j.business_unit_id = ANY(${binder.bind(filters.business_unit_ids)}::int[])`);
  if (filters.department_ids.length)
    where.push(`j.department_id = ANY(${binder.bind(filters.department_ids)}::int[])`);
  if (filters.location_ids.length)
    where.push(`j.work_location_id = ANY(${binder.bind(filters.location_ids)}::int[])`);
  if (filters.legal_entity_ids.length)
    where.push(`j.legal_entity_id::text = ANY(${binder.bind(filters.legal_entity_ids)}::text[])`);

  if (filters.search) {
    const pattern = binder.bind(`%${escapeLike(filters.search)}%`);
    const columns = [
      'u.emp_id',
      "CONCAT_WS(' ', ui.first_name, ui.last_name)",
      'u.email',
      ...(source.searchColumns ?? []),
    ];
    where.push(`(${columns.map((column) => `${column} ILIKE ${pattern}`).join(' OR ')})`);
  }

  // Snapshot before SELECT-only parameters (time zone, paging) are bound: the
  // count query must not carry parameters it does not reference.
  const countParams = [...binder.params];

  const selected = definition.columns
    .map((column) => {
      const expression = selectExpression(column, tz);
      return expression ? `${expression} AS "${column.key}"` : undefined;
    })
    .filter(Boolean);
  if (definition.columns.some((column) => column.customFields))
    selected.push(`cfv.fields AS "${CUSTOM_FIELDS_ALIAS}"`);

  const groupBy = definition.grouped
    ? `GROUP BY ${definition.columns
        .filter((column) => column.sql && !column.aggregate && !isConstant(column.sql))
        .map((column) => column.sql)
        .join(', ')}`
    : '';
  const body = `${source.from}\nWHERE ${where.join('\n  AND ')}`;

  const count = definition.grouped
    ? `SELECT COUNT(*)::int AS total FROM (SELECT 1 ${body}\n${groupBy}) grouped_rows`
    : `SELECT COUNT(*)::int AS total ${body}`;

  let rows = `SELECT ${selected.join(',\n  ')}\n${body}\n${groupBy}\nORDER BY ${source.orderBy}`;
  if (page) {
    rows += `\nLIMIT ${binder.bind(page.limit)} OFFSET ${binder.bind(page.offset)}`;
  }

  return {
    rows: { sql: rows, params: binder.params },
    count: { sql: count, params: countParams },
  };
}

// --- Row shaping ----------------------------------------------------------------

const STATUS_LABELS: Record<string, string> = {
  SUBMITTED: 'Waiting for approval',
  PENDING_APPROVAL: 'Waiting for approval',
  PENDING: 'Waiting for approval',
  IN_APPROVAL: 'In Approval Process',
};

const PAYMENT_MODE_LABELS: Record<string, string> = {
  NONE: 'None',
  PAYROLL: 'Payroll',
  OUTSIDE_PAYROLL: 'Outside Payroll',
};

const titleCase = (code: string) =>
  code
    .toLowerCase()
    .split(/[_\s]+/)
    .filter(Boolean)
    .map((word) => word[0].toUpperCase() + word.slice(1))
    .join(' ');

export const statusLabel = (code: string) => STATUS_LABELS[code] ?? titleCase(code);
export const paymentModeLabel = (code: string | null | undefined) =>
  code ? (PAYMENT_MODE_LABELS[code] ?? titleCase(code)) : PAYMENT_MODE_LABELS.NONE;

const isEmpty = (value: unknown) =>
  value === null || value === undefined || (typeof value === 'string' && value.trim() === '');

function rawValue(column: ExpenseReportColumn, raw: Record<string, unknown>): unknown {
  if (column.customFields) {
    const fields = raw[CUSTOM_FIELDS_ALIAS] as Record<string, unknown> | null | undefined;
    for (const name of column.customFields) {
      if (fields && !isEmpty(fields[name])) return fields[name];
    }
  }
  return raw[column.key];
}

/** A custom-field date may be any string; keep ISO dates, pass others through. */
function normaliseDate(value: unknown): string | null {
  if (isEmpty(value)) return null;
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  const text = String(value).trim();
  const iso = /^(\d{4}-\d{2}-\d{2})/.exec(text);
  return iso ? iso[1] : text;
}

function jsonValue(column: ExpenseReportColumn, value: unknown): string | number | null {
  switch (column.kind) {
    case 'date':
      return normaliseDate(value);
    case 'money':
      return isEmpty(value) ? 0 : Math.round(Number(value) * 100) / 100;
    case 'number':
      return isEmpty(value) ? null : Number(value);
    case 'status':
      return isEmpty(value) ? (column.fallback ?? '') : statusLabel(String(value));
    case 'payment_mode':
      return paymentModeLabel(isEmpty(value) ? null : String(value));
    default:
      return isEmpty(value) ? (column.fallback ?? '') : String(value);
  }
}

/** API row: column keys with normalised values. */
/** Columns a user can show/hide/reorder (currency is implied by the amounts). */
export const selectableColumns = (definition: ExpenseReportDefinition) =>
  definition.columns.filter((column) => !column.fileHidden);

/**
 * Validates a chosen column list (keys, in display order) against the report.
 * Empty or undefined means all selectable columns in their default order.
 */
export function resolveColumnKeys(
  definition: ExpenseReportDefinition,
  keys: readonly string[] | undefined,
): string[] {
  const available = selectableColumns(definition).map((column) => column.key);
  if (!keys?.length) return available;
  const unique = [...new Set(keys.map((key) => key.trim()).filter(Boolean))];
  const unknown = unique.filter((key) => !available.includes(key));
  if (unknown.length) {
    throw new BadRequestException(
      `Unknown column(s) for ${definition.title}: ${unknown.join(', ')}. See GET /reports/expenses/${definition.type}/columns.`,
    );
  }
  return unique;
}

/** API row: column keys with normalised values; `columns` picks and orders them. */
export function toJsonRow(
  definition: ExpenseReportDefinition,
  raw: Record<string, unknown>,
  columns?: readonly string[],
): ExpenseReportRow {
  const all: ExpenseReportRow = Object.fromEntries(
    definition.columns.map((column) => [column.key, jsonValue(column, rawValue(column, raw))]),
  );
  if (!columns) return all;
  const picked: ExpenseReportRow = Object.fromEntries(columns.map((key) => [key, all[key]]));
  // Amounts are meaningless without their currency, so keep it in JSON.
  if ('currency' in all && !('currency' in picked)) picked.currency = all.currency;
  return picked;
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const amountFormat = new Intl.NumberFormat('en-IN', { maximumFractionDigits: 2 });

/** "2026-12-16" -> "16 Dec, 2026" (as shown in Keka); other text is kept. */
export function displayDate(value: string | null): string {
  if (!value) return '';
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  return match ? `${match[3]} ${MONTHS[Number(match[2]) - 1]}, ${match[1]}` : value;
}

/** File row: column labels with display values; amounts carry the row currency. */
export function toFileRow(
  definition: ExpenseReportDefinition,
  raw: Record<string, unknown>,
  columns?: readonly string[],
): ExpenseReportRow {
  const json = toJsonRow(definition, raw);
  const currency = typeof json.currency === 'string' ? json.currency : '';
  const byKey = new Map(definition.columns.map((column) => [column.key, column]));
  const chosen = columns
    ? columns.map((key) => byKey.get(key)!).filter(Boolean)
    : selectableColumns(definition);
  const row: ExpenseReportRow = {};
  for (const column of chosen) {
    const value = json[column.key];
    if (column.kind === 'date') row[column.label] = displayDate(value as string | null);
    else if (column.kind === 'money')
      row[column.label] = `${currency} ${amountFormat.format(Number(value))}`.trim();
    else if (column.kind === 'number') row[column.label] = value ?? '';
    else row[column.label] = value;
  }
  return row;
}
