import { BadRequestException } from '@nestjs/common';
import { ParamBinder } from '../employee/employee-query-base.js';
import { columnKey } from '../platform/report-provider.registry';
import { displayDate, reportTimeZone, shiftDate, todayIn } from '../helpdesk/helpdesk-report.query';
import {
  AssetRecoveredPreset,
  AssetWarrantyExpiryPreset,
  type AssetReportFilterKey,
  type AssetReportFiltersDTO,
} from './dto/asset-report.dto';
import type {
  AssetColumnFilter,
  AssetCustomColumn,
  AssetReportColumn,
  AssetReportDefinition,
  AssetReportRow,
  BuiltAssetReportQuery,
  ParsedAssetReportFilters,
} from './dto/asset-report-definition.dto';

/** JSON previews are capped; full data is available through exports. */
export const ASSET_REPORT_MAX_PAGE_SIZE = 500;

/** Column key prefix of custom-field columns (All Assets in Each Asset Type). */
export const CUSTOM_COLUMN_PREFIX = 'cf_';
const CUSTOM_FIELDS_ALIAS = '__custom_fields';
const MAX_COLUMN_FILTER_LENGTH = 100;

/** Which request property belongs to which filter key. */
const FILTER_FIELDS: Record<keyof AssetReportFiltersDTO, AssetReportFilterKey> = {
  category_ids: 'category_ids',
  type_ids: 'type_ids',
  asset_status: 'asset_status',
  location_ids: 'location_ids',
  employment_status: 'employment_status',
  warranty_status: 'warranty_status',
  warranty_preset: 'warranty_expires_on',
  warranty_from: 'warranty_expires_on',
  warranty_to: 'warranty_expires_on',
  recovered_preset: 'recovered_on',
  recovered_from: 'recovered_on',
  recovered_to: 'recovered_on',
  search: 'search',
  column_filters: 'column_filters',
};

/** Prompt shown when a required filter is missing (as on the Keka report page). */
const REQUIRED_LABELS: Partial<Record<AssetReportFilterKey, string>> = {
  category_ids: 'Asset Category',
  type_ids: 'Asset Type',
  recovered_on: 'Asset Recovered On Date',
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

/** Next N days, today included. */
export function warrantyPresetRange(preset: AssetWarrantyExpiryPreset, today: string) {
  const days = { NEXT_7_DAYS: 7, NEXT_30_DAYS: 30, NEXT_90_DAYS: 90 }[
    preset as Exclude<AssetWarrantyExpiryPreset, 'CUSTOM'>
  ];
  return days ? { from: today, to: shiftDate(today, { days: days - 1 }) } : undefined;
}

/** Last N days before today (Keka: on 18 Dec, Last 7 days is 11-17 Dec). */
export function recoveredPresetRange(preset: AssetRecoveredPreset, today: string) {
  const days = { LAST_7_DAYS: 7, LAST_14_DAYS: 14, LAST_30_DAYS: 30 }[
    preset as Exclude<AssetRecoveredPreset, 'CUSTOM'>
  ];
  return days
    ? { from: shiftDate(today, { days: -days }), to: shiftDate(today, { days: -1 }) }
    : undefined;
}

function resolveRange(
  preset: string | undefined,
  from: string | undefined,
  to: string | undefined,
  presetRange: () => { from: string; to: string } | undefined,
  names: [string, string, string],
): { from?: string; to?: string } {
  if (!preset || preset === 'CUSTOM') return { from, to };
  if (from || to)
    throw new BadRequestException(
      `Use either ${names[0]} or ${names[1]}/${names[2]} (with ${names[0]} CUSTOM), not both.`,
    );
  return presetRange() ?? {};
}

/** Filterable column keys of a report: its selectable columns, plus custom fields where offered. */
function assertColumnFilters(
  definition: AssetReportDefinition,
  raw: Record<string, unknown> | undefined,
): AssetColumnFilter[] {
  if (!raw) return [];
  const known = new Set(selectableColumns(definition).map((column) => column.key));
  const entries: AssetColumnFilter[] = [];
  const invalid: string[] = [];
  for (const [key, value] of Object.entries(raw)) {
    const custom = !!definition.customFieldColumns && isCustomKey(key);
    if (!known.has(key) && !custom) {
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
      `Unknown column filter(s) for ${definition.title}: ${invalid.join(', ')}.`,
    );
  return entries;
}

/**
 * Validates that only this report's filters are used and its required filters
 * are set, resolves date presets (in the report time zone) and normalises the
 * CSV values.
 */
export function parseAssetReportFilters(
  definition: AssetReportDefinition,
  dto: AssetReportFiltersDTO,
  today = todayIn(reportTimeZone()),
): ParsedAssetReportFilters {
  const unsupported = (Object.keys(FILTER_FIELDS) as (keyof AssetReportFiltersDTO)[]).filter(
    (field) => isProvided(dto[field]) && !definition.filters.includes(FILTER_FIELDS[field]),
  );
  if (unsupported.length)
    throw new BadRequestException(
      `${definition.title} does not support filter(s): ${unsupported.join(', ')}`,
    );

  const warranty = resolveRange(
    dto.warranty_preset,
    dto.warranty_from,
    dto.warranty_to,
    () => warrantyPresetRange(dto.warranty_preset!, today),
    ['warranty_preset', 'warranty_from', 'warranty_to'],
  );
  const recovered = resolveRange(
    dto.recovered_preset,
    dto.recovered_from,
    dto.recovered_to,
    () => recoveredPresetRange(dto.recovered_preset!, today),
    ['recovered_preset', 'recovered_from', 'recovered_to'],
  );

  const parsed: ParsedAssetReportFilters = {
    category_ids: csv(dto.category_ids).map((id) => id.toLowerCase()),
    type_ids: csv(dto.type_ids).map((id) => id.toLowerCase()),
    asset_statuses: csv(dto.asset_status),
    location_ids: csv(dto.location_ids),
    employment_statuses: csv(dto.employment_status),
    warranty_statuses: csv(dto.warranty_status),
    warranty_from: warranty.from,
    warranty_to: warranty.to,
    recovered_from: recovered.from,
    recovered_to: recovered.to,
    search: dto.search?.trim() || undefined,
    column_filters: assertColumnFilters(definition, dto.column_filters),
  };

  const missing = definition.requiredFilters.filter((key) => {
    if (key === 'category_ids') return !parsed.category_ids.length;
    if (key === 'type_ids') return !parsed.type_ids.length;
    if (key === 'recovered_on') return !parsed.recovered_from || !parsed.recovered_to;
    return false;
  });
  if (missing.length)
    throw new BadRequestException(
      `Please select ${missing.map((key) => REQUIRED_LABELS[key] ?? key).join(', ')} and click run to view the report.`,
    );
  return parsed;
}

/** The validated filters as stored on a view/schedule/export (only the ones provided). */
export function filtersForStorage(dto: AssetReportFiltersDTO): Record<string, unknown> {
  return Object.fromEntries(
    (Object.keys(FILTER_FIELDS) as (keyof AssetReportFiltersDTO)[])
      .filter((field) => isProvided(dto[field]))
      .map((field) => [field, dto[field]]),
  );
}

// --- SQL ----------------------------------------------------------------------

const personName = (alias: string) =>
  `NULLIF(TRIM(CONCAT_WS(' ', ${alias}.first_name, ${alias}.last_name)), '')`;

/** The user's department from their latest job details. */
const departmentJoin = (userAlias: string, alias: string) => `LEFT JOIN LATERAL (
  SELECT d.name FROM job_details j JOIN departments d ON d.id = j.department_id
  WHERE j.user_id = ${userAlias}.user_id AND j.deleted_at IS NULL
  ORDER BY j.updated_at DESC LIMIT 1
) ${alias} ON TRUE`;

/** Asset identity, type, category and location columns; `a` is the assets row. */
const ASSET_SELECT = `COALESCE(NULLIF(TRIM(a.asset_display_id), ''), NULLIF(TRIM(a.code), ''), a.asset_code) AS asset_label,
  a.name AS asset_name,
  a.description AS asset_description,
  t.asset_type_id::text AS type_id,
  t.type_name,
  c.asset_category_id::text AS category_id,
  c.category_name,
  NULLIF(TRIM(a.location_id), '') AS location_id,
  COALESCE(NULLIF(TRIM(loc.title), ''), NULLIF(TRIM(loc.city), '')) AS location_name`;

const ASSET_JOINS = `LEFT JOIN asset_types t ON t.asset_type_id = a.asset_type_id AND t.company_id = a.company_id
LEFT JOIN asset_categories c ON c.asset_category_id = t.asset_category_id AND c.company_id = a.company_id
LEFT JOIN hrms_address loc ON loc.id::text = TRIM(a.location_id) AND loc.company_id = a.company_id`;

/**
 * Relieved: deactivated, INACTIVE, or exited (an EXITED exit request, or an
 * APPROVED one whose last working day has passed). `$2` = report time zone.
 */
export const RELIEVED_SQL = `(u."isActive" IS FALSE OR u.active_status = 'INACTIVE' OR EXISTS (
    SELECT 1 FROM employee_exit_request x
    WHERE x.employee_id = u.user_id AND x.deleted_at IS NULL
      AND (x.status = 'EXITED'
        OR (x.status = 'APPROVED' AND x.last_working_day < (now() AT TIME ZONE $2::text)::date))))`;

/**
 * One row per (not deleted) asset of the company with its current
 * assignment. `$1` = company id, `$2` = report time zone. Status follows HRMS:
 * an unavailable reason makes an asset Not Available.
 *
 * HRMS has no index on asset_assignments.asset_id or
 * asset_acknowledgements.asset_assignment_id, so the latest row per asset is
 * picked in one pass (DISTINCT ON) and hash-joined, not looked up per asset:
 * a per-row LATERAL scans the whole table for each asset (quadratic).
 */
const INVENTORY_CTE = `SELECT
  a.asset_id::text AS id,
  ${ASSET_SELECT},
  a.purchased_on,
  a.warranty_expires_on,
  CASE WHEN a.warranty_expires_on IS NULL THEN 'NOT_APPLICABLE'
       WHEN a.warranty_expires_on >= (now() AT TIME ZONE $2::text)::date THEN 'ACTIVE'
       ELSE 'EXPIRED' END AS warranty_bucket,
  cond.condition_name,
  CASE WHEN a.unavailable_reason_id IS NOT NULL OR LOWER(TRIM(a.status)) = 'unavailable' THEN 'NOT_AVAILABLE'
       WHEN LOWER(TRIM(a.status)) = 'assigned' THEN 'ASSIGNED'
       ELSE 'AVAILABLE' END AS status_bucket,
  ur.reason_name AS unavailable_reason,
  u.user_id::text AS assignee_user_id,
  asg.assigned_at::date AS assigned_on,
  asg.acknowledgement_required,
  ack.acknowledgement_status,
  u.emp_id AS assignee_number,
  ${personName('ui')} AS assignee_name,
  dep.name AS assignee_department,
  CASE WHEN u.user_id IS NULL THEN NULL
       WHEN ${RELIEVED_SQL} THEN 'RELIEVED'
       ELSE 'WORKING' END AS employment_bucket,
  a.custom_fields_json
FROM assets a
${ASSET_JOINS}
LEFT JOIN asset_conditions cond ON cond.asset_condition_id = a.condition_id
LEFT JOIN asset_unavailable_reasons ur ON ur.asset_unavailable_reason_id = a.unavailable_reason_id
LEFT JOIN (
  SELECT DISTINCT ON (aa.asset_id)
    aa.asset_id, aa.asset_assignment_id, aa.user_id, aa.assigned_at, aa.acknowledgement_required
  FROM asset_assignments aa
  WHERE (aa.company_id = $1::uuid OR aa.company_id IS NULL) AND aa.deleted_at IS NULL
    AND LOWER(TRIM(aa.status)) = 'assigned' AND aa.returned_at IS NULL
  ORDER BY aa.asset_id, aa.assigned_at DESC
) asg ON asg.asset_id = a.asset_id
LEFT JOIN (
  SELECT DISTINCT ON (k.asset_assignment_id) k.asset_assignment_id, k.acknowledgement_status
  FROM asset_acknowledgements k
  WHERE k.company_id = $1::uuid AND k.deleted_at IS NULL
  ORDER BY k.asset_assignment_id, k.created_at DESC
) ack ON ack.asset_assignment_id = asg.asset_assignment_id
LEFT JOIN "user" u ON u.user_id = asg.user_id AND u.company_id = a.company_id
LEFT JOIN user_info ui ON ui.user_id = u.user_id AND ui.deleted_at IS NULL
${departmentJoin('u', 'dep')}
WHERE a.company_id = $1::uuid AND a.deleted_at IS NULL`;

/**
 * One row per recovery of the company, with the assignment it ended and its
 * damage charge, if any. `$1` = company id. Recoveries of assets deleted
 * since are kept: this is a history.
 */
const RECOVERY_CTE = `SELECT
  r.asset_recovery_id::text AS id,
  r.created_at,
  ${ASSET_SELECT},
  u.user_id::text AS assignee_user_id,
  u.emp_id AS assignee_number,
  ${personName('ui')} AS assignee_name,
  dep.name AS assignee_department,
  asg.assigned_at::date AS assigned_on,
  ru.user_id::text AS recovered_by_user_id,
  ${personName('rui')} AS recovered_by_name,
  r.recovered_on,
  rc.condition_name AS recovery_condition,
  dc.collection_source AS damage_collection_source,
  dc.amount AS damage_amount,
  NULLIF(TRIM(dc.damage_note), '') AS damage_note
FROM asset_recoveries r
JOIN assets a ON a.asset_id = r.asset_id AND a.company_id = r.company_id
${ASSET_JOINS}
LEFT JOIN asset_assignments asg ON asg.asset_assignment_id = r.asset_assignment_id
LEFT JOIN "user" u ON u.user_id = asg.user_id AND u.company_id = r.company_id
LEFT JOIN user_info ui ON ui.user_id = u.user_id AND ui.deleted_at IS NULL
${departmentJoin('u', 'dep')}
LEFT JOIN "user" ru ON ru.user_id = r.recovered_by_employee_id AND ru.company_id = r.company_id
LEFT JOIN user_info rui ON rui.user_id = ru.user_id AND rui.deleted_at IS NULL
LEFT JOIN asset_conditions rc ON rc.asset_condition_id = r.resulting_condition_id
LEFT JOIN (
  SELECT DISTINCT ON (ch.asset_recovery_id)
    ch.asset_recovery_id, ch.collection_source, ch.amount, ch.damage_note
  FROM asset_damage_charges ch
  WHERE ch.company_id = $1::uuid AND ch.deleted_at IS NULL
  ORDER BY ch.asset_recovery_id, ch.created_at DESC
) dc ON dc.asset_recovery_id = r.asset_recovery_id
WHERE r.company_id = $1::uuid AND r.deleted_at IS NULL`;

const escapeLike = (value: string) => value.replace(/[\\%_]/g, (ch) => `\\${ch}`);

function selectExpression(column: AssetReportColumn): string {
  return column.kind === 'date' ? `to_char(${column.sql}, 'YYYY-MM-DD')` : column.sql;
}

/** The column as the user sees it, for "contains" column filters (ISO and "16 Dec 2026" dates). */
function displayExpression(column: AssetReportColumn): string {
  if (column.kind === 'date')
    return `CONCAT_WS(' ', to_char(${column.sql}, 'YYYY-MM-DD'), to_char(${column.sql}, 'DD Mon YYYY'))`;
  const text = `(${column.sql})::text`;
  return column.fallback
    ? `COALESCE(NULLIF(${text}, ''), '${column.fallback}')`
    : `COALESCE(${text}, '')`;
}

/**
 * Builds the rows query (optionally paginated) and its count query. `$1` is
 * the company id and, for the inventory reports, `$2` the report time zone;
 * every filter value is bound.
 */
export function buildAssetReportQuery(
  definition: AssetReportDefinition,
  companyId: string,
  filters: ParsedAssetReportFilters,
  page?: { limit: number; offset: number },
): BuiltAssetReportQuery {
  const x = definition.source;
  const binder = new ParamBinder();
  binder.bind(companyId); // $1
  // Only the inventory CTE uses dates relative to today; PostgreSQL rejects unused parameters.
  if (x === 'ast') binder.bind(reportTimeZone()); // $2
  const where: string[] = [];
  const anyOf = (sql: string, values: string[]) => {
    if (values.length) where.push(`${sql} = ANY(${binder.bind(values)}::text[])`);
  };

  anyOf(`${x}.category_id`, filters.category_ids);
  anyOf(`${x}.type_id`, filters.type_ids);
  anyOf(`${x}.location_id`, filters.location_ids);
  if (x === 'ast') {
    anyOf('ast.status_bucket', filters.asset_statuses);
    anyOf('ast.employment_bucket', filters.employment_statuses);
    anyOf('ast.warranty_bucket', filters.warranty_statuses);
    if (filters.warranty_from)
      where.push(`ast.warranty_expires_on >= ${binder.bind(filters.warranty_from)}::date`);
    if (filters.warranty_to)
      where.push(`ast.warranty_expires_on <= ${binder.bind(filters.warranty_to)}::date`);
  } else {
    if (filters.recovered_from)
      where.push(`rec.recovered_on >= ${binder.bind(filters.recovered_from)}::date`);
    if (filters.recovered_to)
      where.push(`rec.recovered_on <= ${binder.bind(filters.recovered_to)}::date`);
  }
  if (filters.search) {
    const pattern = binder.bind(`%${escapeLike(filters.search)}%`);
    const columns = [
      'asset_label',
      'asset_name',
      'asset_description',
      'assignee_number',
      'assignee_name',
    ];
    where.push(`(${columns.map((column) => `${x}.${column} ILIKE ${pattern}`).join(' OR ')})`);
  }
  const byKey = new Map(definition.columns.map((column) => [column.key, column]));
  for (const { key, text, field } of filters.column_filters) {
    const column = isCustomKey(key) ? undefined : byKey.get(key);
    if (!column && !field) {
      // A custom field the selected types do not have: nothing matches.
      where.push('FALSE');
      continue;
    }
    const pattern = binder.bind(`%${escapeLike(text)}%`);
    const expression = column
      ? displayExpression(column)
      : `COALESCE(${x}.custom_fields_json ->> ${binder.bind(field)}, '')`;
    where.push(`${expression} ILIKE ${pattern}`);
  }

  // The count query must not carry the paging parameters.
  const countParams = [...binder.params];
  const cte = `WITH ${x} AS (\n${x === 'ast' ? INVENTORY_CTE : RECOVERY_CTE}\n)`;
  const body = `FROM ${x}${where.length ? `\nWHERE ${where.join('\n  AND ')}` : ''}`;

  const selected = definition.columns.map(
    (column) => `${selectExpression(column)} AS "${column.key}"`,
  );
  if (definition.customFieldColumns)
    selected.push(`${x}.custom_fields_json AS "${CUSTOM_FIELDS_ALIAS}"`);
  let rows = `${cte}\nSELECT ${selected.join(',\n  ')}\n${body}\nORDER BY ${definition.orderBy}`;
  if (page) rows += `\nLIMIT ${binder.bind(page.limit)} OFFSET ${binder.bind(page.offset)}`;

  return {
    rows: { sql: rows, params: binder.params },
    count: { sql: `${cte}\nSELECT COUNT(*)::int AS total ${body}`, params: countParams },
  };
}

// --- Custom-field columns -------------------------------------------------------

export const isCustomKey = (key: string) =>
  key.startsWith(CUSTOM_COLUMN_PREFIX) && key.length > CUSTOM_COLUMN_PREFIX.length;

/**
 * Columns for the custom attributes of the selected asset types, in the
 * order given (deduplicated by key). Attributes are matched by name, as HRMS
 * stores custom values under the attribute name.
 */
export function customColumns(
  definition: AssetReportDefinition,
  attributes: readonly { id: string; name: string }[],
): AssetCustomColumn[] {
  const standardLabels = new Set(definition.columns.map((column) => column.label.toLowerCase()));
  const byKey = new Map<string, AssetCustomColumn>();
  for (const { id, name } of attributes) {
    const trimmed = name.trim();
    if (!trimmed) continue;
    const slug =
      columnKey(trimmed) ||
      id
        .replace(/[^a-z0-9]/gi, '')
        .slice(0, 12)
        .toLowerCase();
    const key = `${CUSTOM_COLUMN_PREFIX}${slug}`;
    if (byKey.has(key)) continue;
    const label = standardLabels.has(trimmed.toLowerCase()) ? `${trimmed} (Custom)` : trimmed;
    byKey.set(key, { key, label, name: trimmed });
  }
  return [...byKey.values()];
}

/** Resolves custom-field column filters to the attribute names stored in custom_fields_json. */
export function withCustomFilterNames(
  filters: ParsedAssetReportFilters,
  custom: readonly AssetCustomColumn[],
): ParsedAssetReportFilters {
  const names = new Map(custom.map((column) => [column.key, column.name]));
  return {
    ...filters,
    column_filters: filters.column_filters.map((filter) =>
      isCustomKey(filter.key) ? { ...filter, field: names.get(filter.key) ?? null } : filter,
    ),
  };
}

// --- Row shaping ----------------------------------------------------------------

/** Columns a user can show/hide/reorder (JSON-only companions excluded). */
export const selectableColumns = (definition: AssetReportDefinition) =>
  definition.columns.filter((column) => !column.detailOf);

/**
 * Validates a chosen column list (keys, in display order) against the report.
 * Custom-field keys pass when the report offers them; they are matched to the
 * selected types' fields when the report runs. Empty or undefined means all
 * selectable columns in their default order.
 */
export function resolveColumnKeys(
  definition: AssetReportDefinition,
  keys: readonly string[] | undefined,
): string[] {
  const available = selectableColumns(definition).map((column) => column.key);
  if (!keys?.length) return available;
  const unique = [...new Set(keys.map((key) => key.trim()).filter(Boolean))];
  const unknown = unique.filter(
    (key) => !available.includes(key) && !(definition.customFieldColumns && isCustomKey(key)),
  );
  if (unknown.length)
    throw new BadRequestException(
      `Unknown column(s) for ${definition.title}: ${unknown.join(', ')}. See GET /reports/assets/${definition.type}/columns.`,
    );
  return unique;
}

/**
 * The columns a run or file shows, in order: the chosen keys (or every
 * standard column followed by every custom column). Custom keys the selected
 * types do not have are dropped (e.g. a field deleted after a view was saved).
 */
export function outputColumns(
  definition: AssetReportDefinition,
  chosen: readonly string[] | undefined,
  custom: readonly AssetCustomColumn[],
): { key: string; label: string; kind: string }[] {
  const standard = new Map(selectableColumns(definition).map((column) => [column.key, column]));
  const customByKey = new Map(custom.map((column) => [column.key, column]));
  const keys = chosen?.length ? chosen : [...standard.keys(), ...customByKey.keys()];
  return keys.flatMap((key) => {
    const column = standard.get(key);
    if (column) return [{ key, label: column.label, kind: column.kind }];
    const field = customByKey.get(key);
    return field ? [{ key, label: field.label, kind: 'text' }] : [];
  });
}

const isEmpty = (value: unknown) =>
  value === null || value === undefined || (typeof value === 'string' && value.trim() === '');

function jsonValue(column: AssetReportColumn, value: unknown): string | number | null {
  switch (column.kind) {
    case 'date':
      return isEmpty(value) ? null : String(value as string).slice(0, 10);
    case 'money':
      return isEmpty(value) ? null : Number(value);
    default:
      return isEmpty(value) ? (column.fallback ?? '') : String(value as string);
  }
}

/** A custom value as text: lists joined, objects as JSON, empty as ''. */
function customValue(value: unknown): string {
  if (isEmpty(value)) return '';
  if (Array.isArray(value))
    return value
      .map((item) => customValue(item))
      .filter(Boolean)
      .join(', ');
  if (typeof value === 'object') return JSON.stringify(value);
  return String(value as string | number | boolean);
}

/**
 * API row: column keys with normalised values. `columns` picks and orders
 * them (with JSON-only companions); custom columns are appended per `custom`.
 */
export function toJsonRow(
  definition: AssetReportDefinition,
  raw: Record<string, unknown>,
  columns?: readonly string[],
  custom: readonly AssetCustomColumn[] = [],
): AssetReportRow {
  const all: AssetReportRow = Object.fromEntries(
    definition.columns.map((column) => [column.key, jsonValue(column, raw[column.key])]),
  );
  const fields = (raw[CUSTOM_FIELDS_ALIAS] ?? {}) as Record<string, unknown>;
  for (const field of custom) all[field.key] = customValue(fields[field.name]);

  const keys = outputColumns(definition, columns, custom).map((column) => column.key);
  const picked: AssetReportRow = {};
  for (const key of keys) {
    picked[key] = all[key];
    for (const detail of definition.columns.filter((column) => column.detailOf === key))
      picked[detail.key] = all[detail.key];
  }
  return picked;
}

/** File row: column labels with display values, every row with the same keys. */
export function toFileRow(
  definition: AssetReportDefinition,
  raw: Record<string, unknown>,
  columns: readonly string[] | undefined,
  custom: readonly AssetCustomColumn[] = [],
): AssetReportRow {
  const json = toJsonRow(definition, raw, undefined, custom);
  const byKey = new Map(definition.columns.map((column) => [column.key, column]));
  const row: AssetReportRow = {};
  for (const { key, label, kind } of outputColumns(definition, columns, custom)) {
    const value = json[key];
    if (kind === 'date') row[label] = displayDate(value as string | null);
    else if (kind === 'money') row[label] = value ?? byKey.get(key)?.fallback ?? '';
    else row[label] = value;
  }
  return row;
}
