import { BadRequestException } from '@nestjs/common';
import {
  EMPLOYEE_JOINS,
  ParamBinder,
  buildEmployeeWhere,
  withClause,
  type EmployeeQueryContext,
} from '../employee-query-base.js';
import {
  CustomReportFieldType,
  CustomReportMatch,
  CustomReportOperator as Op,
  MAX_CONDITION_VALUES,
  MAX_VALUE_LENGTH,
  NO_NUL,
  type CustomReportCondition,
  type CustomReportConditionDTO,
  type CustomReportConditionValue,
  type CustomReportDefinition,
  type CustomReportDefinitionDTO,
  type CustomReportField,
  type CustomReportQueryInput,
  type SqlQuery,
} from './dto/employee-custom-report.dto.js';
import { requireField, type FieldCatalogue } from './employee-custom-report.catalogue.js';
import { FIELD_JOINS, FULL_NAME_SQL } from './employee-custom-report.fields.js';
import { formatFormula, parseFormula, resolveFormula } from './employee-custom-report.formula.js';

const OPERATORS: Record<CustomReportFieldType, readonly Op[]> = {
  [CustomReportFieldType.TEXT]: [
    Op.CONTAINS,
    Op.NOT_CONTAINS,
    Op.IS,
    Op.IS_NOT,
    Op.EMPTY,
    Op.NOT_EMPTY,
  ],
  [CustomReportFieldType.CHOICE]: [Op.ANY_OF, Op.NONE_OF, Op.EMPTY, Op.NOT_EMPTY],
  [CustomReportFieldType.DATE]: [
    Op.BETWEEN,
    Op.ON_OR_AFTER,
    Op.ON_OR_BEFORE,
    Op.EMPTY,
    Op.NOT_EMPTY,
  ],
};

/** What an ID number accepts: the number itself may be masked for whoever runs the report. */
const PRESENCE_OPERATORS: readonly Op[] = [Op.EMPTY, Op.NOT_EMPTY];
const operatorsOf = (field: CustomReportField) =>
  field.fullSql ? PRESENCE_OPERATORS : OPERATORS[field.type];

const escapeLike = (value: string) => value.replace(/[\\%_]/g, (ch) => `\\${ch}`);

// ---------------------------------------------------------------------------
// Validation
// ---------------------------------------------------------------------------

/** True for a real calendar date written YYYY-MM-DD. */
export function isIsoDate(value: unknown): value is string {
  // PostgreSQL has no year 0.
  if (typeof value !== 'string' || !/^(?!0000)\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(value);
}

const isText = (value: unknown): value is string =>
  typeof value === 'string' &&
  value.trim() !== '' &&
  value.length <= MAX_VALUE_LENGTH &&
  NO_NUL.test(value);

function resolveValue(
  field: CustomReportField,
  operator: Op,
  value: unknown,
): CustomReportConditionValue | undefined {
  const fail = (expected: string) =>
    new BadRequestException(`The ${field.label} condition needs ${expected}.`);
  switch (operator) {
    case Op.EMPTY:
    case Op.NOT_EMPTY:
      return undefined;
    case Op.ANY_OF:
    case Op.NONE_OF:
      if (
        !Array.isArray(value) ||
        !value.length ||
        value.length > MAX_CONDITION_VALUES ||
        !value.every(isText)
      )
        throw fail(`a list of 1 to ${MAX_CONDITION_VALUES} values`);
      return [...new Set(value)];
    case Op.BETWEEN: {
      const { from, to } = (value ?? {}) as { from?: unknown; to?: unknown };
      if (!isIsoDate(from) || !isIsoDate(to) || from > to)
        throw fail('from and to dates (YYYY-MM-DD), from no later than to');
      return { from, to };
    }
    case Op.ON_OR_AFTER:
    case Op.ON_OR_BEFORE:
      if (!isIsoDate(value)) throw fail('a date (YYYY-MM-DD)');
      return value;
    default:
      if (!isText(value)) throw fail(`text of up to ${MAX_VALUE_LENGTH} characters`);
      return value.trim();
  }
}

function resolveCondition(
  condition: CustomReportConditionDTO,
  fields: FieldCatalogue,
): CustomReportCondition {
  const field = requireField(fields, condition.field);
  if (!operatorsOf(field).includes(condition.operator))
    throw new BadRequestException(
      `${field.label} accepts these operators: ${operatorsOf(field).join(', ')}`,
    );
  const value = resolveValue(field, condition.operator, condition.value);
  return {
    field: field.key,
    operator: condition.operator,
    ...(value === undefined ? {} : { value }),
  };
}

/** Checks every field, operator, value and the formula of a report; 400 when something doesn't fit. */
export function resolveDefinition(
  input: CustomReportDefinitionDTO,
  fields: FieldCatalogue,
): CustomReportDefinition {
  const columns = input.columns.map((key) => requireField(fields, key).key);
  const group_by = (input.group_by ?? []).map((key) => {
    const field = requireField(fields, key);
    if (field.type !== CustomReportFieldType.CHOICE)
      throw new BadRequestException(`Reports can't be grouped by ${field.label}.`);
    return field.key;
  });
  const conditions = (input.conditions ?? []).map((c) => resolveCondition(c, fields));
  return {
    columns,
    group_by,
    match: input.match ?? CustomReportMatch.ALL,
    formula: input.formula == null ? null : resolveFormula(input.formula, conditions.length),
    conditions,
  };
}

// ---------------------------------------------------------------------------
// SQL
// ---------------------------------------------------------------------------

/** Output column of a field in the `employees` CTE. Keys were checked against the catalogue. */
const col = (key: string) => `"${key}"`;

/** One condition over the `employees` CTE. Blank values match the negative operators. */
function conditionSql(condition: CustomReportCondition, binder: ParamBinder): string {
  const column = col(condition.field);
  const { value } = condition;
  const like = () => `${binder.bind(`%${escapeLike(value as string)}%`)}::text`;
  const bind = (v: unknown) => `${binder.bind(v)}::text`;
  // Dates are YYYY-MM-DD text, so byte order is date order.
  const date = `${column} COLLATE "C"`;
  switch (condition.operator) {
    case Op.EMPTY:
      return `${column} IS NULL`;
    case Op.NOT_EMPTY:
      return `${column} IS NOT NULL`;
    case Op.CONTAINS:
      return `${column} ILIKE ${like()}`;
    case Op.NOT_CONTAINS:
      return `COALESCE(${column}, '') NOT ILIKE ${like()}`;
    case Op.IS:
      return `LOWER(${column}) = LOWER(${bind(value)})`;
    case Op.IS_NOT:
      return `LOWER(COALESCE(${column}, '')) <> LOWER(${bind(value)})`;
    case Op.ANY_OF:
      return `${column} = ANY(${binder.bind(value)}::text[])`;
    case Op.NONE_OF:
      return `COALESCE(${column}, '') <> ALL(${binder.bind(value)}::text[])`;
    case Op.ON_OR_AFTER:
      return `${date} >= ${bind(value)}`;
    case Op.ON_OR_BEFORE:
      return `${date} <= ${bind(value)}`;
    case Op.BETWEEN: {
      const { from, to } = value as { from: string; to: string };
      return `${date} BETWEEN ${bind(from)} AND ${bind(to)}`;
    }
  }
}

/** The report's conditions, joined by its formula, or by all or any. */
function conditionsSql(definition: CustomReportDefinition, binder: ParamBinder): string {
  const parts = definition.conditions.map((c) => `(${conditionSql(c, binder)})`);
  return definition.formula
    ? formatFormula(parseFormula(definition.formula), (position) => parts[position - 1])
    : parts.join(definition.match === CustomReportMatch.ANY ? ' OR ' : ' AND ');
}

/**
 * `WITH ... employees AS (...)`: one row per employee the viewer may see, with
 * the given fields as columns and only the joins those fields need.
 */
function employeesCte(
  ctx: EmployeeQueryContext,
  fields: readonly CustomReportField[],
  binder: ParamBinder,
  extraWhere: (bind: (value: unknown) => string) => string[] = () => [],
): string {
  // Binds the company as $1, so it goes before the extra conditions.
  const { ctes, where } = buildEmployeeWhere(ctx, binder);
  const extra = extraWhere((value) => binder.bind(value));
  const joins = [...new Set(fields.flatMap((field) => field.join ?? []))].map(
    (join) => FIELD_JOINS[join],
  );
  const select = [
    'u.user_id AS user_id',
    `LOWER(${FULL_NAME_SQL}) AS sort_name`,
    ...fields.map((field) => `${field.sql} AS ${col(field.key)}`),
  ];
  return withClause([
    ...ctes,
    `employees AS (
  SELECT ${select.join(',\n    ')}
${[EMPLOYEE_JOINS, ...joins].join('\n')}
  WHERE ${[...where, ...extra].join('\n    AND ')}
)`,
  ]);
}

/** The run-time filters that EmployeeFilters doesn't cover. */
const runFilters =
  ({ employmentTypes, joinedFrom, joinedTo }: CustomReportQueryInput) =>
  (bind: (value: unknown) => string): string[] => [
    ...(employmentTypes?.length
      ? [`j.employment_type = ANY(${bind(employmentTypes)}::text[])`]
      : []),
    ...(joinedFrom ? [`j.date_of_joining >= ${bind(joinedFrom)}::date`] : []),
    ...(joinedTo ? [`j.date_of_joining <= ${bind(joinedTo)}::date`] : []),
  ];

/** Row (one page, or every row without `page`) and total queries. Every request value is bound. */
export function buildCustomReportQueries(
  input: CustomReportQueryInput,
  page?: { limit: number; offset: number },
): { rows: SqlQuery; count: SqlQuery } {
  const { definition } = input;
  const shown = [...new Set([...definition.columns, ...definition.group_by])];
  const keys = [...new Set([...shown, ...definition.conditions.map((c) => c.field)])];

  const binder = new ParamBinder();
  const cte = employeesCte(
    input,
    keys.map((key) => requireField(input.fields, key)),
    binder,
    runFilters(input),
  );

  const where: string[] = [];
  if (definition.conditions.length) where.push(`(${conditionsSql(definition, binder)})`);
  const search = input.search?.trim();
  if (search) {
    const pattern = binder.bind(`%${escapeLike(search)}%`);
    where.push(`(${shown.map((key) => `${col(key)} ILIKE ${pattern}`).join(' OR ')})`);
  }
  const filter = where.length ? `\nWHERE ${where.join('\n  AND ')}` : '';

  const count = {
    sql: `${cte}SELECT COUNT(*)::int AS total FROM employees${filter}`,
    params: [...binder.params],
  };
  const order = [
    ...definition.group_by.map((key) => `${col(key)} NULLS LAST`),
    'sort_name NULLS LAST',
    'user_id',
  ];
  const rows = {
    sql: `${cte}SELECT user_id, ${shown.map(col).join(', ')} FROM employees${filter}
ORDER BY ${order.join(', ')}${
      page ? `\nLIMIT ${binder.bind(page.limit)} OFFSET ${binder.bind(page.offset)}` : ''
    }`,
    params: binder.params,
  };
  return { rows, count };
}

/** One boolean per field: does any employee the viewer can see have a value? */
export function buildFieldsWithDataQuery(
  ctx: EmployeeQueryContext,
  fields: readonly CustomReportField[],
): SqlQuery {
  const binder = new ParamBinder();
  const cte = employeesCte(ctx, fields, binder);
  const select = fields.map(
    ({ key }) => `COALESCE(BOOL_OR(${col(key)} IS NOT NULL), FALSE) AS ${col(key)}`,
  );
  return { sql: `${cte}SELECT ${select.join(',\n  ')} FROM employees`, params: binder.params };
}

/** Distinct values of a choice field with employee counts, A to Z. */
export function buildFieldValuesQueries(
  ctx: EmployeeQueryContext,
  field: CustomReportField,
  search: string | undefined,
  page: { limit: number; offset: number },
): { rows: SqlQuery; count: SqlQuery } {
  const binder = new ParamBinder();
  const cte = employeesCte(ctx, [field], binder);
  const column = col(field.key);
  const text = search?.trim();
  const filter = `WHERE ${column} IS NOT NULL${
    text ? ` AND ${column} ILIKE ${binder.bind(`%${escapeLike(text)}%`)}` : ''
  }`;
  const count = {
    sql: `${cte}SELECT COUNT(DISTINCT ${column})::int AS total FROM employees ${filter}`,
    params: [...binder.params],
  };
  const rows = {
    sql: `${cte}SELECT ${column} AS value, COUNT(*)::int AS count FROM employees ${filter}
GROUP BY ${column} ORDER BY ${column}
LIMIT ${binder.bind(page.limit)} OFFSET ${binder.bind(page.offset)}`,
    params: binder.params,
  };
  return { rows, count };
}
