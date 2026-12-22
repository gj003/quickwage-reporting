import { BadRequestException } from '@nestjs/common';
import { ParamBinder } from '../employee/employee-query-base.js';
import type { HelpdeskDatePreset } from '../helpdesk/dto/helpdesk-report.dto';
import {
  displayDate,
  presetRange,
  reportTimeZone,
  todayIn,
} from '../helpdesk/helpdesk-report.query';
import {
  HiringDatePreset,
  type HiringFilterKey,
  type HiringReportFiltersDTO,
} from './dto/hiring-report.dto';
import type {
  BuiltSqlQuery,
  HiringAggregation,
  HiringColumn,
  HiringInsightDefinition,
  HiringSourceContext,
  HiringSummaryRow,
  ParsedHiringFilters,
} from './dto/hiring-report-definition.dto';

/** JSON pages are capped; full data is available through exports. */
export const HIRING_REPORT_MAX_PAGE_SIZE = 500;
/** Rows read for the chart and highlights. */
export const HIRING_SUMMARY_MAX_ROWS = 500;
/** Insights with a date filter cover this period when none is given. */
export const HIRING_DEFAULT_DATE_PRESET = HiringDatePreset.LAST_3_MONTHS;

/** Which request property belongs to which filter key. */
const FILTER_FIELDS: Record<keyof HiringReportFiltersDTO, HiringFilterKey> = {
  date_preset: 'date_range',
  from_date: 'date_range',
  to_date: 'date_range',
  department_ids: 'department_ids',
  job_listing_ids: 'job_listing_ids',
  recruiter_ids: 'recruiter_ids',
  sources: 'sources',
  search: 'search',
};

const FILTER_LABELS: Record<HiringFilterKey, string> = {
  date_range: 'Date Range',
  department_ids: 'Department',
  job_listing_ids: 'Job',
  recruiter_ids: 'Recruiter',
  sources: 'Source',
  search: 'Search',
};

const csv = (value: string | undefined): string[] => [
  ...new Set(
    (value ?? '')
      .split(',')
      .map((v) => v.trim())
      .filter(Boolean),
  ),
];

const isSet = (value: unknown) => value !== undefined && value !== null && value !== '';

/**
 * Validates that only this insight's filters are used and the required ones
 * are set, resolves the date preset (default: last 3 months) in the report
 * time zone and normalises the CSV values.
 */
export function parseHiringReportFilters(
  definition: HiringInsightDefinition,
  dto: HiringReportFiltersDTO,
  today = todayIn(reportTimeZone()),
): ParsedHiringFilters {
  const unsupported = (Object.keys(FILTER_FIELDS) as (keyof HiringReportFiltersDTO)[]).filter(
    (field) => isSet(dto[field]) && !definition.filters.includes(FILTER_FIELDS[field]),
  );
  if (unsupported.length)
    throw new BadRequestException(
      `${definition.title} does not support filter(s): ${unsupported.join(', ')}`,
    );

  const missing = (definition.requiredFilters ?? []).filter(
    (key) =>
      !(Object.keys(FILTER_FIELDS) as (keyof HiringReportFiltersDTO)[]).some(
        (field) => FILTER_FIELDS[field] === key && isSet(dto[field]),
      ),
  );
  if (missing.length)
    throw new BadRequestException(
      `Please select ${missing.map((key) => FILTER_LABELS[key]).join(', ')} and click run`,
    );

  let { from_date, to_date } = dto;
  if (dto.date_preset && dto.date_preset !== HiringDatePreset.CUSTOM) {
    if (from_date || to_date)
      throw new BadRequestException(
        'Use either date_preset or from_date/to_date (with date_preset CUSTOM), not both.',
      );
    ({ from_date, to_date } = resolvePreset(dto.date_preset, today));
  }
  if (definition.filters.includes('date_range') && !from_date && !to_date)
    ({ from_date, to_date } = resolvePreset(HIRING_DEFAULT_DATE_PRESET, today));
  else if (definition.filters.includes('date_range')) {
    // An open-ended custom range starts with the data / ends today.
    from_date ??= '1900-01-01';
    to_date ??= today > from_date ? today : from_date;
  }

  const search = dto.search?.trim();
  return {
    from_date,
    to_date,
    department_ids: csv(dto.department_ids).map(Number),
    job_listing_ids: csv(dto.job_listing_ids).map((id) => id.toLowerCase()),
    recruiter_ids: csv(dto.recruiter_ids).map((id) => id.toLowerCase()),
    sources: csv(dto.sources).map((source) => source.toLowerCase()),
    search: search ? search : undefined,
  };
}

/** Every hiring preset but CUSTOM has the same value as a helpdesk one. */
export function resolvePreset(preset: HiringDatePreset, today: string) {
  const range = presetRange(preset as string as HelpdeskDatePreset, today);
  if (!range) throw new BadRequestException(`Unknown date preset ${preset}`);
  return range;
}

/** The validated filters as stored on a view/schedule/export (only the ones provided). */
export function filtersForStorage(dto: HiringReportFiltersDTO): Record<string, unknown> {
  return Object.fromEntries(
    (Object.keys(FILTER_FIELDS) as (keyof HiringReportFiltersDTO)[])
      .filter((field) => isSet(dto[field]))
      .map((field) => [field, dto[field]]),
  );
}

// --- SQL ----------------------------------------------------------------------

/** The source context a definition builds its `r` rows with. */
export function sourceContext(
  binder: ParamBinder,
  filters: ParsedHiringFilters,
): HiringSourceContext {
  const bind = (value: unknown) => binder.bind(value);
  return {
    filters,
    bind,
    dateMatch: (expr) =>
      filters.from_date && filters.to_date
        ? `((${expr}) AT TIME ZONE $2::text)::date BETWEEN ${bind(filters.from_date)}::date AND ${bind(filters.to_date)}::date`
        : 'TRUE',
    departmentMatch: (expr) =>
      filters.department_ids.length
        ? `${expr} = ANY(${bind(filters.department_ids)}::int[])`
        : 'TRUE',
    jobMatch: (expr) =>
      filters.job_listing_ids.length
        ? `${expr} = ANY(${bind(filters.job_listing_ids)}::uuid[])`
        : 'TRUE',
    sourceMatch: (expr) =>
      filters.sources.length ? `LOWER(${expr}) = ANY(${bind(filters.sources)}::text[])` : 'TRUE',
    recruiterMatch: (expr) =>
      filters.recruiter_ids.length
        ? `${expr} = ANY(${bind(filters.recruiter_ids)}::uuid[])`
        : 'TRUE',
    recruiterOverlap: (expr) =>
      filters.recruiter_ids.length
        ? `COALESCE(${expr}, ARRAY[]::uuid[]) && ${bind(filters.recruiter_ids)}::uuid[]`
        : 'TRUE',
  };
}

const escapeLike = (value: string) => value.replace(/[\\%_]/g, (ch) => `\\${ch}`);

function selectExpression(column: HiringColumn): string {
  if (column.kind !== 'date') return column.sql;
  if (column.dateOnly) return `to_char((${column.sql})::date, 'YYYY-MM-DD')`;
  return `to_char((${column.sql})::timestamptz AT TIME ZONE $2::text, 'YYYY-MM-DD')`;
}

interface BuildOptions {
  page?: { limit: number; offset: number };
  /** Plain row cap (summary queries). */
  max?: number;
}

/** Starts a statement: `$1` company id, `$2` report time zone, then the `r` CTE. */
function withSource(
  definition: HiringInsightDefinition,
  companyId: string,
  filters: ParsedHiringFilters,
) {
  const binder = new ParamBinder();
  binder.bind(companyId); // $1
  binder.bind(reportTimeZone()); // $2
  const ctx = sourceContext(binder, filters);
  const where: string[] = [];
  if (filters.search && definition.searchColumns?.length) {
    const pattern = binder.bind(`%${escapeLike(filters.search)}%`);
    where.push(
      `(${definition.searchColumns.map((column) => `${column} ILIKE ${pattern}`).join(' OR ')})`,
    );
  }
  // `base` types $1/$2 for statements that do not otherwise use them.
  const cte = `WITH base AS (SELECT $1::uuid AS company_id, $2::text AS time_zone),
r AS (\n${definition.source(ctx)}\n)`;
  return { binder, cte, where };
}

function body(aggregation: HiringAggregation, where: string[]) {
  const conditions = [...where, ...(aggregation.where ?? [])];
  const whereSql = conditions.length ? `\nWHERE ${conditions.join('\n  AND ')}` : '';
  const groupBy = aggregation.groupBy ? `\nGROUP BY ${aggregation.groupBy}` : '';
  return `FROM r${whereSql}${groupBy}`;
}

function selectSql(aggregation: HiringAggregation) {
  return aggregation.columns
    .map((column) => `${selectExpression(column)} AS "${column.key}"`)
    .join(',\n  ');
}

/**
 * Builds the statistics table query (optionally paginated) and its count
 * query. Every filter value is bound.
 */
export function buildHiringTableQuery(
  definition: HiringInsightDefinition,
  companyId: string,
  filters: ParsedHiringFilters,
  options: BuildOptions = {},
): { rows: BuiltSqlQuery; count: BuiltSqlQuery } {
  const { binder, cte, where } = withSource(definition, companyId, filters);
  const table = definition.table;
  const from = body(table, where);
  // Snapshot before the paging parameters: the count query must not carry
  // parameters it does not reference.
  const countParams = [...binder.params];

  let rows = `${cte}\nSELECT ${selectSql(table)}\n${from}`;
  if (table.orderBy) rows += `\nORDER BY ${table.orderBy}`;
  if (options.page)
    rows += `\nLIMIT ${binder.bind(options.page.limit)} OFFSET ${binder.bind(options.page.offset)}`;

  const count = table.groupBy
    ? `${cte}\nSELECT COUNT(*)::int AS total FROM (SELECT 1 ${from}) grouped_rows`
    : `${cte}\nSELECT COUNT(*)::int AS total ${from}`;
  return {
    rows: { sql: rows, params: binder.params },
    count: { sql: count, params: countParams },
  };
}

/** The query behind the chart and highlights (the table when no summary is defined). */
export function buildHiringSummaryQuery(
  definition: HiringInsightDefinition,
  companyId: string,
  filters: ParsedHiringFilters,
): BuiltSqlQuery {
  const { binder, cte, where } = withSource(definition, companyId, filters);
  const summary = definition.summary ?? definition.table;
  let sql = `${cte}\nSELECT ${selectSql(summary)}\n${body(summary, where)}`;
  if (summary.orderBy) sql += `\nORDER BY ${summary.orderBy}`;
  sql += `\nLIMIT ${binder.bind(HIRING_SUMMARY_MAX_ROWS)}`;
  return { sql, params: binder.params };
}

// --- Row shaping ----------------------------------------------------------------

const isEmpty = (value: unknown) =>
  value === null || value === undefined || (typeof value === 'string' && value.trim() === '');

const round = (value: number, digits: number) => {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
};

export function jsonValue(column: HiringColumn, value: unknown): string | number | null {
  switch (column.kind) {
    case 'date':
      return isEmpty(value) ? null : String(value as string).slice(0, 10);
    case 'count':
      return isEmpty(value) ? 0 : Number(value);
    case 'number':
      return isEmpty(value) ? null : Number(value);
    case 'percent':
      return isEmpty(value) ? 0 : round(Number(value), 2);
    case 'days':
      return isEmpty(value) ? null : round(Number(value), 1);
    default:
      return isEmpty(value) ? (column.fallback ?? '') : String(value as string);
  }
}

/** Summary rows with normalised values (numbers as numbers). */
export function toSummaryRow(
  aggregation: HiringAggregation,
  raw: Record<string, unknown>,
): HiringSummaryRow {
  return Object.fromEntries(
    aggregation.columns.map((column) => [column.key, jsonValue(column, raw[column.key])]),
  );
}

/**
 * Validates a chosen column list (keys, in display order) against the table.
 * Empty or undefined means every column in default order.
 */
export function resolveColumnKeys(
  definition: HiringInsightDefinition,
  keys: readonly string[] | undefined,
): string[] {
  const available = definition.table.columns.map((column) => column.key);
  if (!keys?.length) return available;
  const unique = [...new Set(keys.map((key) => key.trim()).filter(Boolean))];
  const unknown = unique.filter((key) => !available.includes(key));
  if (unknown.length)
    throw new BadRequestException(
      `Unknown column(s) for ${definition.title}: ${unknown.join(', ')}. See GET /reports/hiring/${definition.type}/columns.`,
    );
  return unique;
}

/** API row: column keys with normalised values; `columns` picks and orders them. */
export function toJsonRow(
  definition: HiringInsightDefinition,
  raw: Record<string, unknown>,
  columns?: readonly string[],
): HiringSummaryRow {
  const byKey = new Map(definition.table.columns.map((column) => [column.key, column]));
  const keys = columns ?? definition.table.columns.map((column) => column.key);
  return Object.fromEntries(keys.map((key) => [key, jsonValue(byKey.get(key)!, raw[key])]));
}

/** File row: column labels with display values. */
export function toFileRow(
  definition: HiringInsightDefinition,
  raw: Record<string, unknown>,
  columns?: readonly string[],
): HiringSummaryRow {
  const byKey = new Map(definition.table.columns.map((column) => [column.key, column]));
  const keys = columns ?? definition.table.columns.map((column) => column.key);
  const row: HiringSummaryRow = {};
  for (const key of keys) {
    const column = byKey.get(key)!;
    const value = jsonValue(column, raw[key]);
    if (column.kind === 'date') row[column.label] = displayDate(value as string | null);
    else if (column.kind === 'percent') row[column.label] = `${value}%`;
    else if (column.kind === 'number' || column.kind === 'days') row[column.label] = value ?? '';
    else row[column.label] = value;
  }
  return row;
}
