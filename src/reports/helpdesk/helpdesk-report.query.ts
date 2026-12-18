import { BadRequestException } from '@nestjs/common';
import { DEFAULT_BUSINESS_TIME_ZONE } from 'src/common/utility';
import { ParamBinder } from '../employee/employee-query-base.js';
import {
  HelpdeskDatePreset,
  HelpdeskTicketPriority,
  HelpdeskTicketStatus,
  type HelpdeskReportFilterKey,
  type HelpdeskReportFiltersDTO,
} from './dto/helpdesk-report.dto';
import type {
  BuiltHelpdeskReportQuery,
  HelpdeskReportColumn,
  HelpdeskReportDefinition,
  HelpdeskReportRow,
  ParsedHelpdeskReportFilters,
} from './dto/helpdesk-report-definition.dto';

/** JSON previews are capped; full data is available through exports. */
export const HELPDESK_REPORT_MAX_PAGE_SIZE = 500;

/** Calendar dates are taken in this zone (env REPORT_TIME_ZONE, default Asia/Kolkata). */
export const reportTimeZone = (): string =>
  process.env.REPORT_TIME_ZONE || DEFAULT_BUSINESS_TIME_ZONE;

/** Today's date (YYYY-MM-DD) in a time zone. */
export function todayIn(timeZone: string, now = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now);
}

/** Adds days/months/years to a YYYY-MM-DD date (calendar arithmetic, clamped to month end). */
export function shiftDate(date: string, { days = 0, months = 0, years = 0 }): string {
  const [y, m, d] = date.split('-').map(Number);
  const targetMonth = m - 1 + months + years * 12;
  const lastDay = new Date(Date.UTC(y, targetMonth + 1, 0)).getUTCDate();
  const shifted = new Date(Date.UTC(y, targetMonth, Math.min(d, lastDay) + days));
  return shifted.toISOString().slice(0, 10);
}

/** First day of a preset range ending today (both inclusive). */
export function presetRange(
  preset: HelpdeskDatePreset,
  today: string,
): { from_date: string; to_date: string } | undefined {
  const start = (() => {
    switch (preset) {
      case HelpdeskDatePreset.LAST_7_DAYS:
        return shiftDate(today, { days: -6 });
      case HelpdeskDatePreset.LAST_14_DAYS:
        return shiftDate(today, { days: -13 });
      case HelpdeskDatePreset.LAST_30_DAYS:
        return shiftDate(today, { days: -29 });
      case HelpdeskDatePreset.LAST_3_MONTHS:
        return shiftDate(shiftDate(today, { months: -3 }), { days: 1 });
      case HelpdeskDatePreset.LAST_6_MONTHS:
        return shiftDate(shiftDate(today, { months: -6 }), { days: 1 });
      case HelpdeskDatePreset.LAST_1_YEAR:
        return shiftDate(shiftDate(today, { years: -1 }), { days: 1 });
      default:
        return undefined;
    }
  })();
  return start ? { from_date: start, to_date: today } : undefined;
}

/** Which request property belongs to which filter key. */
const FILTER_FIELDS: Record<keyof HelpdeskReportFiltersDTO, HelpdeskReportFilterKey> = {
  date_preset: 'date_preset',
  from_date: 'date_range',
  to_date: 'date_range',
  status: 'status',
  category_ids: 'category_ids',
  priority: 'priority',
  closing_reason_ids: 'closing_reason_ids',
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
 * Validates that only this report's filters are used, resolves the date
 * preset (in the report time zone) and normalises the CSV values.
 */
export function parseHelpdeskReportFilters(
  definition: HelpdeskReportDefinition,
  dto: HelpdeskReportFiltersDTO,
  today = todayIn(reportTimeZone()),
): ParsedHelpdeskReportFilters {
  const unsupported = (Object.keys(FILTER_FIELDS) as (keyof HelpdeskReportFiltersDTO)[]).filter(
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

  let { from_date, to_date } = dto;
  if (dto.date_preset && dto.date_preset !== HelpdeskDatePreset.CUSTOM) {
    if (from_date || to_date)
      throw new BadRequestException(
        'Use either date_preset or from_date/to_date (with date_preset CUSTOM), not both.',
      );
    ({ from_date, to_date } = presetRange(dto.date_preset, today)!);
  }

  if (definition.closedAtLeastYearsAgo) {
    const cutoff = shiftDate(today, { years: -definition.closedAtLeastYearsAgo });
    const late = [from_date, to_date].filter((date) => date && date > cutoff);
    if (late.length)
      throw new BadRequestException(
        `${definition.title} covers tickets closed at least ${definition.closedAtLeastYearsAgo} years ago: dates must be on or before ${cutoff}.`,
      );
  }

  const search = dto.search?.trim();
  return {
    from_date,
    to_date,
    statuses: csv(dto.status),
    category_ids: csv(dto.category_ids).map((id) => id.toLowerCase()),
    priorities: csv(dto.priority),
    closing_reason_ids: csv(dto.closing_reason_ids).map((id) => id.toLowerCase()),
    search: search ? search : undefined,
  };
}

/** The validated filters as stored on a view/schedule/export (only the ones provided). */
export function filtersForStorage(dto: HelpdeskReportFiltersDTO): Record<string, unknown> {
  return Object.fromEntries(
    (Object.keys(FILTER_FIELDS) as (keyof HelpdeskReportFiltersDTO)[])
      .filter((field) => dto[field] !== undefined && dto[field] !== '')
      .map((field) => [field, dto[field]]),
  );
}

// --- SQL ----------------------------------------------------------------------

/** HRMS statuses (open, reopened, awaiting_response, ...) in Keka's four buckets. */
export const STATUS_BUCKET_SQL = `CASE REPLACE(LOWER(TRIM(t.status)), ' ', '_')
    WHEN 'in_progress' THEN 'IN_PROGRESS'
    WHEN 'on_hold' THEN 'ON_HOLD'
    WHEN 'closed' THEN 'CLOSED'
    WHEN 'resolved' THEN 'CLOSED'
    ELSE 'OPEN' END`;

/** HRMS priorities; `normal` or none is "NA" / No Priority. */
export const PRIORITY_BUCKET_SQL = `CASE LOWER(TRIM(COALESCE(t.priority, '')))
    WHEN 'high' THEN 'HIGH' WHEN 'urgent' THEN 'HIGH' WHEN 'critical' THEN 'HIGH'
    WHEN 'medium' THEN 'MEDIUM'
    WHEN 'low' THEN 'LOW'
    ELSE 'NA' END`;

const personName = (alias: string) =>
  `NULLIF(TRIM(CONCAT_WS(' ', ${alias}.first_name, ${alias}.last_name)), '')`;

const jobTitleJoin = (userAlias: string, alias: string) => `LEFT JOIN LATERAL (
  SELECT COALESCE(NULLIF(TRIM(des.name), ''), NULLIF(TRIM(j.secondary_job_title), '')) AS job_title
  FROM job_details j LEFT JOIN designations des ON des.id = j.designation_id
  WHERE j.user_id = ${userAlias}.user_id AND j.deleted_at IS NULL
  ORDER BY j.updated_at DESC LIMIT 1
) ${alias} ON TRUE`;

const CATEGORY_NAME_SQL = `COALESCE(NULLIF(TRIM(c.name), ''), NULLIF(TRIM(t.category), ''), 'Uncategorized')`;

/**
 * One row per ticket of the company. `$1` = company id, `$2` = report time
 * zone. The raiser's company scopes the tickets (organization_id is
 * nullable in HRMS; when set it must match too).
 */
const TICKETS_CTE_SELECT = `SELECT
  t.helpdesk_ticket_id AS id,
  t.ticket_code,
  t.subject,
  ${STATUS_BUCKET_SQL} AS status_bucket,
  ${PRIORITY_BUCKET_SQL} AS priority_bucket,
  COALESCE(t.helpdesk_category_id::text, ${CATEGORY_NAME_SQL}) AS category_key,
  ${CATEGORY_NAME_SQL} AS category_name,
  CONCAT_WS(' > ', NULLIF(TRIM(c.category_code), ''), ${CATEGORY_NAME_SQL}) AS category_label,
  t.created_at,
  t.updated_at,
  t.first_response_due_at,
  t.first_responded_at,
  t.due_at,
  t.resolved_at,
  t.closed_at,
  t.resolution_minutes,
  t.on_hold_reason,
  t.csat_score,
  cr.reason AS closing_reason,
  u.emp_id AS raiser_number,
  ${personName('ui')} AS raiser_name,
  rjt.job_title AS raiser_job_title,
  t.assigned_to_employee_id::text AS assignee_key,
  au.emp_id AS assignee_number,
  ${personName('aui')} AS assignee_name,
  ajt.job_title AS assignee_job_title,
  date_trunc('month', t.created_at AT TIME ZONE $2::text) AS created_month
FROM helpdesk_tickets t
JOIN "user" u ON u.user_id = t.submitted_by_employee_id AND u.company_id::text = $1
LEFT JOIN user_info ui ON ui.user_id = u.user_id AND ui.deleted_at IS NULL
LEFT JOIN helpdesk_categories c ON c.helpdesk_category_id = t.helpdesk_category_id
LEFT JOIN helpdesk_closing_reasons cr ON cr.helpdesk_closing_reason_id = t.closing_reason_id
LEFT JOIN "user" au ON au.user_id = t.assigned_to_employee_id
LEFT JOIN user_info aui ON aui.user_id = au.user_id AND aui.deleted_at IS NULL
${jobTitleJoin('u', 'rjt')}
${jobTitleJoin('au', 'ajt')}`;

const escapeLike = (value: string) => value.replace(/[\\%_]/g, (ch) => `\\${ch}`);

function selectExpression(column: HelpdeskReportColumn): string {
  if (column.kind !== 'date') return column.sql;
  return `to_char((${column.sql}) AT TIME ZONE $2::text, 'YYYY-MM-DD')`;
}

/**
 * Builds the rows query (optionally paginated) and its count query. `$1` is
 * the company id and `$2` the report time zone; every filter value is bound.
 */
export function buildHelpdeskReportQuery(
  definition: HelpdeskReportDefinition,
  companyId: string,
  filters: ParsedHelpdeskReportFilters,
  page?: { limit: number; offset: number },
): BuiltHelpdeskReportQuery {
  const binder = new ParamBinder();
  binder.bind(companyId); // $1
  binder.bind(reportTimeZone()); // $2
  const where = [
    't.deleted_at IS NULL',
    '(t.organization_id IS NULL OR t.organization_id::text = $1)',
  ];

  if (definition.dateColumn) {
    const date = `((${definition.dateColumn}) AT TIME ZONE $2::text)::date`;
    if (filters.from_date) where.push(`${date} >= ${binder.bind(filters.from_date)}::date`);
    if (filters.to_date) where.push(`${date} <= ${binder.bind(filters.to_date)}::date`);
    if (definition.closedAtLeastYearsAgo)
      where.push(
        `${date} <= ((now() AT TIME ZONE $2::text)::date - ${binder.bind(definition.closedAtLeastYearsAgo)}::int * INTERVAL '1 year')::date`,
      );
  }
  if (filters.statuses.length)
    where.push(`(${STATUS_BUCKET_SQL}) = ANY(${binder.bind(filters.statuses)}::text[])`);
  if (filters.priorities.length)
    where.push(`(${PRIORITY_BUCKET_SQL}) = ANY(${binder.bind(filters.priorities)}::text[])`);
  if (filters.category_ids.length)
    where.push(`t.helpdesk_category_id::text = ANY(${binder.bind(filters.category_ids)}::text[])`);
  if (filters.closing_reason_ids.length)
    where.push(
      `t.closing_reason_id::text = ANY(${binder.bind(filters.closing_reason_ids)}::text[])`,
    );
  if (filters.search) {
    const pattern = binder.bind(`%${escapeLike(filters.search)}%`);
    const columns = [
      't.ticket_code',
      't.subject',
      'u.emp_id',
      "CONCAT_WS(' ', ui.first_name, ui.last_name)",
      "CONCAT_WS(' ', aui.first_name, aui.last_name)",
      CATEGORY_NAME_SQL,
    ];
    where.push(`(${columns.map((column) => `${column} ILIKE ${pattern}`).join(' OR ')})`);
  }

  // Snapshot before the paging parameters: the count query must not carry
  // parameters it does not reference.
  const countParams = [...binder.params];

  const cte = `WITH tk AS (\n${TICKETS_CTE_SELECT}\nWHERE ${where.join('\n  AND ')}\n)`;
  const outerWhere = definition.where?.length ? `\nWHERE ${definition.where.join(' AND ')}` : '';
  const groupBy = definition.groupBy ? `\nGROUP BY ${definition.groupBy}` : '';
  const body = `FROM tk${outerWhere}${groupBy}`;

  const selected = definition.columns.map(
    (column) => `${selectExpression(column)} AS "${column.key}"`,
  );
  let rows = `${cte}\nSELECT ${selected.join(',\n  ')}\n${body}\nORDER BY ${definition.orderBy}`;
  if (page) rows += `\nLIMIT ${binder.bind(page.limit)} OFFSET ${binder.bind(page.offset)}`;

  const count = definition.groupBy
    ? `${cte}\nSELECT COUNT(*)::int AS total FROM (SELECT 1 ${body}) grouped_rows`
    : `${cte}\nSELECT COUNT(*)::int AS total ${body}`;

  return {
    rows: { sql: rows, params: binder.params },
    count: { sql: count, params: countParams },
  };
}

// --- Row shaping ----------------------------------------------------------------

export const STATUS_LABELS: Record<HelpdeskTicketStatus, string> = {
  OPEN: 'Open',
  IN_PROGRESS: 'In Progress',
  ON_HOLD: 'On Hold',
  CLOSED: 'Closed',
};

export const PRIORITY_LABELS: Record<HelpdeskTicketPriority, string> = {
  NA: 'NA',
  LOW: 'Low',
  MEDIUM: 'Medium',
  HIGH: 'High',
};

export const DATE_PRESET_LABELS: Record<HelpdeskDatePreset, string> = {
  LAST_7_DAYS: 'Last 7 days',
  LAST_14_DAYS: 'Last 14 days',
  LAST_30_DAYS: 'Last 30 days',
  LAST_3_MONTHS: 'Last 3 months',
  LAST_6_MONTHS: 'Last 6 months',
  LAST_1_YEAR: 'Last 1 year',
  CUSTOM: 'Custom Range',
};

const CSAT_LABELS: Record<number, string> = {
  1: 'Very Dissatisfied',
  2: 'Dissatisfied',
  3: 'Neutral',
  4: 'Satisfied',
  5: 'Very Satisfied',
};

const plural = (n: number, unit: string) => `${n} ${unit}${n === 1 ? '' : 's'}`;

/** Minutes as Keka shows durations: "4 minutes", "2 hours 37 minutes", "2 days 3 hours". */
export function formatDuration(minutes: number | null | undefined): string {
  if (minutes === null || minutes === undefined || !Number.isFinite(minutes)) return '-';
  const total = Math.max(0, Math.round(minutes));
  if (total < 60) return plural(total, 'minute');
  if (total < 24 * 60) {
    const hours = Math.floor(total / 60);
    const rest = total % 60;
    return rest ? `${plural(hours, 'hour')} ${plural(rest, 'minute')}` : plural(hours, 'hour');
  }
  const days = Math.floor(total / (24 * 60));
  const hours = Math.floor((total % (24 * 60)) / 60);
  return hours ? `${plural(days, 'day')} ${plural(hours, 'hour')}` : plural(days, 'day');
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** "2026-12-17" -> "17 Dec 2026" (as shown in Keka helpdesk reports). */
export function displayDate(value: string | null): string {
  if (!value) return '';
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  return match ? `${match[3]} ${MONTHS[Number(match[2]) - 1]} ${match[1]}` : value;
}

const isEmpty = (value: unknown) =>
  value === null || value === undefined || (typeof value === 'string' && value.trim() === '');

function jsonValue(column: HelpdeskReportColumn, value: unknown): string | number | null {
  switch (column.kind) {
    case 'date':
      return isEmpty(value) ? null : String(value).slice(0, 10);
    case 'duration':
      return formatDuration(isEmpty(value) ? null : Number(value));
    case 'number':
      return isEmpty(value) ? null : Number(value);
    case 'count':
      return isEmpty(value) ? 0 : Number(value);
    case 'priority':
      return PRIORITY_LABELS[value as HelpdeskTicketPriority] ?? PRIORITY_LABELS.NA;
    case 'status':
      return (
        STATUS_LABELS[value as HelpdeskTicketStatus] ??
        (isEmpty(value) ? '' : String(value as string))
      );
    case 'csat':
      return isEmpty(value) ? '' : (CSAT_LABELS[Number(value)] ?? String(value));
    default:
      return isEmpty(value) ? (column.fallback ?? '') : String(value);
  }
}

/** Columns a user can show/hide/reorder (JSON-only companions excluded). */
export const selectableColumns = (definition: HelpdeskReportDefinition) =>
  definition.columns.filter((column) => !column.detailOf);

/**
 * Validates a chosen column list (keys, in display order) against the report.
 * Empty or undefined means all selectable columns in their default order.
 */
export function resolveColumnKeys(
  definition: HelpdeskReportDefinition,
  keys: readonly string[] | undefined,
): string[] {
  const available = selectableColumns(definition).map((column) => column.key);
  if (!keys?.length) return available;
  const unique = [...new Set(keys.map((key) => key.trim()).filter(Boolean))];
  const unknown = unique.filter((key) => !available.includes(key));
  if (unknown.length) {
    throw new BadRequestException(
      `Unknown column(s) for ${definition.title}: ${unknown.join(', ')}. See GET /reports/helpdesk/${definition.type}/columns.`,
    );
  }
  return unique;
}

/** API row: column keys with normalised values; `columns` picks and orders them. */
export function toJsonRow(
  definition: HelpdeskReportDefinition,
  raw: Record<string, unknown>,
  columns?: readonly string[],
): HelpdeskReportRow {
  const all: HelpdeskReportRow = Object.fromEntries(
    definition.columns.map((column) => [column.key, jsonValue(column, raw[column.key])]),
  );
  if (!columns) return all;
  const picked: HelpdeskReportRow = {};
  for (const key of columns) {
    picked[key] = all[key];
    for (const detail of definition.columns.filter((column) => column.detailOf === key))
      picked[detail.key] = all[detail.key];
  }
  return picked;
}

/** File row: column labels with display values. */
export function toFileRow(
  definition: HelpdeskReportDefinition,
  raw: Record<string, unknown>,
  columns?: readonly string[],
): HelpdeskReportRow {
  const json = toJsonRow(definition, raw);
  const byKey = new Map(definition.columns.map((column) => [column.key, column]));
  const chosen = columns
    ? columns.map((key) => byKey.get(key)!).filter(Boolean)
    : selectableColumns(definition);
  const row: HelpdeskReportRow = {};
  for (const column of chosen) {
    const value = json[column.key];
    if (column.kind === 'date') row[column.label] = displayDate(value as string | null);
    else if (column.kind === 'number') row[column.label] = value ?? '';
    else row[column.label] = value;
  }
  return row;
}
