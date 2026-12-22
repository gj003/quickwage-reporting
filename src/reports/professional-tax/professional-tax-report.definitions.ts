/**
 * Payroll > Reports > Professional Tax Reports and LWF Statutory Forms, on
 * the payroll run report engine. Sources:
 *
 * - finalized payroll: PT gross (the month's gross), the PT deducted
 *   (taxAndStat.effective.pt) and LWF employee / employer contributions
 *   (effective.lwfEmployee / lwfEmployer);
 * - payroll_run_input PT_OVERRIDE rows (amount, run start - end range,
 *   details.regular_employee_amount);
 * - the PT state and establishment of an employee: user_payroll's pt_state /
 *   pt_establishment_id, else the pay group's PT setting (type_settings
 *   state / establishment_id), else its PT filing detail; the state falls
 *   back to the work location's state. The LWF state is the work location's
 *   state, else the pay group's LWF setting state.
 */
import type { PayrollRunFilterKey } from '../payroll-run/dto/payroll-run-report.dto';
import type {
  PayrollRunReportDefinition,
  PayrollRunRow,
  RunRowData,
  RunSourceContext,
  RunStaticColumn,
} from '../payroll-run/dto/payroll-run-report-definition.dto';
import {
  BUSINESS_UNIT,
  BY_EMPLOYEE,
  CALC_JSON,
  COST_CENTER,
  DEPARTMENT,
  EMPLOYEE,
  JOB_TITLE,
  LOCATION,
  PAYROLL_TYPE,
  SUB_DEPARTMENT,
  jsonNumber,
  periodIndex,
  text,
} from '../payroll-run/payroll-run-report.definitions';
import type { ReportFormat } from '../report.types';
import { perEmployee, perRun } from '../pf-statutory/pf-statutory-report.definitions';
import {
  LwfReportType as L,
  ProfessionalTaxReportType as T,
} from './dto/professional-tax-report.dto';

// --- SQL sources -----------------------------------------------------------------------

/** The pay group's latest active contribution setting of a type. */
const setting = (type: string, payGroup: string) => `LEFT JOIN LATERAL (
    SELECT s.type_settings FROM payroll_contribution_setting s
    WHERE s.organization_id = $1::uuid AND s.payroll_pay_group_id::text = ${payGroup}
      AND UPPER(s.contribution_type) = '${type}' AND s.deleted_at IS NULL AND s.status = 'active'
    ORDER BY s.is_enabled DESC, s.updated_at DESC LIMIT 1
  ) cs ON TRUE`;

/** PT state and establishment of a user in a pay group. */
const ptJoin = (payGroup: string, user: string) => `
LEFT JOIN LATERAL (
  SELECT COALESCE(NULLIF(TRIM(up.pt_state), ''), NULLIF(TRIM(cs.type_settings ->> 'state'), ''),
      (SELECT x.state FROM ex x WHERE x.user_id = ${user})) AS state,
    COALESCE(NULLIF(TRIM(up.pt_establishment_id), ''), NULLIF(TRIM(cs.type_settings ->> 'establishment_id'), ''),
      NULLIF(TRIM(fd.establishment_id), ''), NULLIF(TRIM(fd.registration_number), '')) AS establishment,
    up.monthly_salary, up.annual_salary
  FROM (SELECT 1) one
  LEFT JOIN LATERAL (
    SELECT p.* FROM user_payroll p WHERE p.user_id = ${user} AND p.deleted_at IS NULL
    ORDER BY p.updated_at DESC LIMIT 1
  ) up ON TRUE
  ${setting('PT', payGroup)}
  LEFT JOIN LATERAL (
    SELECT f.establishment_id, f.registration_number FROM payroll_statutory_filing_detail f
    WHERE f.organization_id = $1::uuid AND f.payroll_pay_group_id::text = ${payGroup}
      AND UPPER(f.filing_type) = 'PT' AND f.deleted_at IS NULL
    ORDER BY f.updated_at DESC LIMIT 1
  ) fd ON TRUE
) st ON TRUE`;

/** LWF state of a user in a pay group. */
const lwfJoin = (payGroup: string, user: string) => `
LEFT JOIN LATERAL (
  SELECT COALESCE((SELECT x.state FROM ex x WHERE x.user_id = ${user}),
      NULLIF(TRIM(cs.type_settings ->> 'state'), '')) AS state,
    NULL::text AS establishment, NULL::numeric AS monthly_salary, NULL::numeric AS annual_salary
  FROM (SELECT 1) one
  ${setting('LWF', payGroup)}
) st ON TRUE`;

/** Some calculation of the array has the effective amount(s). */
const PAID = (calcs: string, ...keys: string[]) =>
  `EXISTS (SELECT 1 FROM jsonb_array_elements(${calcs}) sc
    WHERE ${keys.map((key) => jsonNumber(`sc #> '{calculation_json,taxAndStat,effective,${key}}'`)).join(' + ')} > 0)`;

/** The base rows with their state / establishment, filtered by State and Establishment ID. */
function withState(
  ctx: RunSourceContext,
  base: string,
  join: typeof ptJoin,
  where: string[] = [],
): string {
  const all = [...where];
  if (ctx.filters.states.length)
    all.push(
      `LOWER(st.state) = ANY(${ctx.bind(ctx.filters.states.map((s) => s.toLowerCase()))}::text[])`,
    );
  if (ctx.filters.establishment_id)
    all.push(`st.establishment = ${ctx.bind(ctx.filters.establishment_id)}`);
  return `SELECT b.*, st.state AS state_name, st.establishment, st.monthly_salary, st.annual_salary
FROM (${base}) b${join('b.pay_group_id', 'b.user_id')}${all.length ? `\nWHERE ${all.join('\n  AND ')}` : ''}`;
}

const jsonAmount = (expr: string) =>
  `CASE WHEN (${expr}) ~ '^-?[0-9]+(\\.[0-9]+)?$' THEN (${expr})::numeric END`;

/** PT overrides of the financial year with the month's finalized gross and regular PT. */
const ptOverrides = (ctx: RunSourceContext) => {
  const fy = ctx.filters.financial_year!;
  return withState(
    ctx,
    `SELECT i.employee_id AS user_id, i.pay_group_id::text AS pay_group_id, i.run_start_date,
  i.run_end_date, i.comment, i.amount AS pt_override, c.gross_earnings,
  COALESCE(${jsonAmount("i.details ->> 'regular_employee_amount'")}, ${jsonNumber("c.regular -> 'pt'")}) AS regular_pt
FROM payroll_run_input i
LEFT JOIN LATERAL (
  SELECT c.gross_earnings, c.calculation_json #> '{taxAndStat,regular}' AS regular
  FROM payroll_employee_calculations c
  WHERE c.organization_id = $1::uuid AND c.employee_id = i.employee_id AND c.deleted_at IS NULL
    AND c.status = 'FINALIZED' AND c.run_start_date = i.run_start_date
  ORDER BY c.created_at DESC LIMIT 1
) c ON TRUE
WHERE i.organization_id = $1::uuid AND i.section = 'PT_OVERRIDE' AND i.deleted_at IS NULL
  AND COALESCE(i.status, 'ACTIVE') = 'ACTIVE'
  AND i.run_start_date BETWEEN ${ctx.bind(`${fy.from.year}-04-01`)}::date AND ${ctx.bind(`${fy.to.year}-03-31`)}::date
  AND ${ctx.payGroupMatch('i.pay_group_id::text')}`,
    ptJoin,
  );
};

/** One row per employee and month of the calendar year (or the month) with LWF. */
const lwfMonths = (ctx: RunSourceContext) => {
  const p = ctx.filters.period;
  const year = p?.year ?? ctx.filters.year!;
  const range = p
    ? [periodIndex(p)]
    : { from: periodIndex({ year, month: 1 }), to: periodIndex({ year, month: 12 }) };
  return withState(
    ctx,
    `SELECT k.user_id, MAX(k.pay_group_id) AS pay_group_id, k.payroll_year, k.payroll_month,
  jsonb_agg(${CALC_JSON('k')}) AS calcs
FROM (${ctx.calcs(range)}) k
GROUP BY k.user_id, k.payroll_year, k.payroll_month`,
    lwfJoin,
    [PAID('b.calcs', 'lwfEmployee', 'lwfEmployer')],
  );
};

// --- Columns ---------------------------------------------------------------------------

const money = (key: string, label: string, value: (row: RunRowData) => number) =>
  ({ key, label, kind: 'money', value }) as RunStaticColumn;
const sqlMoney = (key: string, label: string, sql: string): RunStaticColumn => ({
  key,
  label,
  kind: 'money',
  sql,
});
const STATE = text('state', 'State', 'src.state_name');
const ESTABLISHMENT = text('establishment_id', 'Establishment ID', 'src.establishment');

const MONTH_NAMES = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];
const MONTH_CODES = MONTH_NAMES.map((name) => name.slice(0, 3).toUpperCase());

/** PT State Wise rows: per state and establishment, employees, gross and tax. */
function stateWise(rows: RunRowData[]) {
  const groups = new Map<
    string,
    {
      state: string | null;
      establishment: string | null;
      users: Set<string>;
      gross: number;
      tax: number;
    }
  >();
  for (const row of rows) {
    const state = (row.src.state_name as string | null) ?? null;
    const establishment = (row.src.establishment as string | null) ?? null;
    const key = `${state ?? ''}\u0000${establishment ?? ''}`;
    const group = groups.get(key) ?? { state, establishment, users: new Set(), gross: 0, tax: 0 };
    group.users.add(String(row.src.user_id));
    group.gross += row.a.gross_a;
    group.tax += row.a.professional_tax;
    groups.set(key, group);
  }
  return [...groups.values()]
    .sort((a, b) => (a.state ?? '').localeCompare(b.state ?? ''))
    .map((g) => {
      const query = new URLSearchParams({
        ...selection(rows),
        ...(g.state ? { states: g.state } : {}),
        ...(g.establishment ? { establishment_id: g.establishment } : {}),
      });
      return {
        state: g.state,
        establishment_id: g.establishment,
        total_employees: g.users.size,
        total_gross_amount: Math.round(g.gross * 100) / 100,
        total_tax_amount: Math.round(g.tax * 100) / 100,
        // Keka's Actions menu: the state's Form 5 is the PT Monthly Statement of that state.
        actions: `${T.MONTHLY_STATEMENT}?${query.toString()}`,
      };
    });
}

/** The selected pay groups and month, for the per-state Form 5 link. */
function selection(rows: RunRowData[]): Record<string, string> {
  const f = rows[0]?.filters;
  if (!f?.period) return {};
  return {
    pay_group_ids: f.pay_group_ids.join(','),
    year: String(f.period.year),
    month: MONTH_CODES[f.period.month - 1],
  };
}

const stateTotals = (rows: PayrollRunRow[]) => ({
  total_employees: rows.reduce((s, r) => s + Number(r.total_employees ?? 0), 0),
  total_gross_amount: rows.reduce((s, r) => s + Number(r.total_gross_amount ?? 0), 0),
  total_tax_amount: rows.reduce((s, r) => s + Number(r.total_tax_amount ?? 0), 0),
});

// --- Definitions -----------------------------------------------------------------------

const MONTH: PayrollRunFilterKey[] = ['pay_group_ids', 'year', 'month'];
const ORG: PayrollRunFilterKey[] = [
  'cost_center_ids',
  'business_unit_ids',
  'department_ids',
  'location_ids',
];
const LIST: PayrollRunFilterKey[] = ['search', 'column_filters'];
const XLSX: ReportFormat[] = ['xlsx'];

const ptDefinitions: PayrollRunReportDefinition[] = [
  {
    output: 'view',
    formats: XLSX,
    type: T.MONTHLY_STATEMENT,
    title: 'PT Monthly Statement',
    description: 'View PT Monthly Statement for the selected month.',
    filenameBase: 'pt-monthly-statement',
    filters: [...MONTH, 'states', 'establishment_id', ...ORG, ...LIST],
    requiredFilters: MONTH,
    orderBy: `${BY_EMPLOYEE}, src.calc_id`,
    columns: [
      ...EMPLOYEE,
      JOB_TITLE,
      DEPARTMENT,
      SUB_DEPARTMENT,
      LOCATION,
      BUSINESS_UNIT,
      COST_CENTER,
      PAYROLL_TYPE,
      money('pt_gross', 'PT Gross', (r) => r.a.gross_a),
      money('tax_amount', 'Tax Amount', (r) => r.a.professional_tax),
      STATE,
      ESTABLISHMENT,
    ],
    source: (ctx) => withState(ctx, perRun(ctx), ptJoin, [PAID('b.calcs', 'pt')]),
  },
  {
    output: 'view',
    formats: XLSX,
    type: T.OVERRIDES,
    title: 'PT Override Report',
    description: "View employees' PT override report with override range and comment.",
    filenameBase: 'pt-override-report',
    filters: ['pay_group_ids', 'financial_year', ...ORG, ...LIST],
    requiredFilters: ['pay_group_ids', 'financial_year'],
    orderBy: `${BY_EMPLOYEE}, src.run_start_date`,
    columns: [
      ...EMPLOYEE,
      DEPARTMENT,
      LOCATION,
      SUB_DEPARTMENT,
      BUSINESS_UNIT,
      COST_CENTER,
      sqlMoney(
        'gross_salary',
        'Gross Salary',
        'ROUND(COALESCE(src.gross_earnings, src.monthly_salary, src.annual_salary / 12), 2)',
      ),
      sqlMoney('monthly_regular_pt', 'Monthly Regular PT', 'src.regular_pt'),
      sqlMoney('pt_override', 'PT Override', 'src.pt_override'),
      text(
        'override_range',
        'Override Range',
        `CASE WHEN src.run_end_date IS NULL
            OR date_trunc('month', src.run_end_date) = date_trunc('month', src.run_start_date)
          THEN to_char(src.run_start_date, 'Mon YYYY')
          ELSE to_char(src.run_start_date, 'Mon YYYY') || ' - ' || to_char(src.run_end_date, 'Mon YYYY') END`,
      ),
      text('comment', 'Comment', 'src.comment'),
    ],
    source: (ctx) => ptOverrides(ctx),
  },
  {
    output: 'view',
    formats: ['xlsx', 'pdf'],
    type: T.STATE_WISE,
    title: 'PT State Wise Report (Form 5)',
    description: 'View Monthly state wise aggregate PT Tax Amounts report.',
    filenameBase: 'pt-state-wise-report',
    filters: [...MONTH, ...LIST],
    requiredFilters: MONTH,
    orderBy: BY_EMPLOYEE,
    columns: [
      text('state', 'State', 'NULL::text'),
      text('establishment_id', 'Establishment Id', 'NULL::text'),
      { key: 'total_employees', label: 'Total Employees', kind: 'number' },
      { key: 'total_gross_amount', label: 'Total Gross Amount', kind: 'money' },
      { key: 'total_tax_amount', label: 'Total Tax Amount', kind: 'money' },
      text('actions', 'Actions', 'NULL::text'),
    ],
    source: (ctx) => {
      const p = ctx.filters.period!;
      return withState(ctx, perEmployee(ctx, p, p), ptJoin, [PAID('b.calcs', 'pt')]);
    },
    summarise: (rows) => stateWise(rows),
    tiles: stateTotals,
  },
];

const lwfDefinitions: PayrollRunReportDefinition[] = [
  {
    output: 'view',
    formats: ['xlsx', 'pdf'],
    schedulable: false,
    type: L.CONTRIBUTION_FORM,
    title: 'LWF Contribution Forms',
    description:
      'LWF contribution form of a state: employees with LWF deducted in the month (or each month of the year), with employee and employer contributions.',
    filenameBase: 'lwf-contribution-form',
    filters: ['pay_group_ids', 'year', 'month', 'states', ...ORG.slice(0, 3), ...LIST],
    requiredFilters: ['pay_group_ids', 'year', 'states'],
    orderBy: `src.payroll_year, src.payroll_month, ${BY_EMPLOYEE}`,
    columns: [
      text(
        'month',
        'Month',
        `to_char(make_date(src.payroll_year, src.payroll_month, 1), 'Mon YYYY')`,
      ),
      ...EMPLOYEE,
      STATE,
      money('gross_wages', 'Gross Wages', (r) => r.a.gross_a),
      money('employee_contribution', 'Employee Contribution', (r) => r.a.lwf_employee),
      money('employer_contribution', 'Employer Contribution', (r) => r.a.lwf_employer),
      money('total_contribution', 'Total Contribution', (r) => r.a.lwf_employee + r.a.lwf_employer),
    ],
    source: (ctx) => lwfMonths(ctx),
  },
];

export const PROFESSIONAL_TAX_REPORT_DEFINITIONS: ReadonlyMap<string, PayrollRunReportDefinition> =
  new Map(ptDefinitions.map((definition) => [definition.type, definition]));
export const LWF_REPORT_DEFINITIONS: ReadonlyMap<string, PayrollRunReportDefinition> = new Map(
  lwfDefinitions.map((definition) => [definition.type, definition]),
);

/** "LWF contribution form for the month of June". */
export const lwfFormLabel = (month: number) =>
  `LWF contribution form for the month of ${MONTH_NAMES[month - 1]}`;
export { MONTH_CODES };

/** State / Establishment ID dropdowns: PT states and establishments, and LWF states, per pay group. */
export const STATE_OPTIONS_SQL = `
SELECT DISTINCT x.kind, x.value AS id, x.pay_group_id
FROM (
  SELECT 'ptStates' AS kind, NULLIF(TRIM(p.pt_state), '') AS value, p.payroll_pay_group_id::text AS pay_group_id
  FROM user_payroll p JOIN "user" u ON u.user_id = p.user_id
  WHERE u.company_id = $1::uuid AND u.deleted_at IS NULL AND p.deleted_at IS NULL
  UNION
  SELECT 'ptEstablishments', NULLIF(TRIM(p.pt_establishment_id), ''), p.payroll_pay_group_id::text
  FROM user_payroll p JOIN "user" u ON u.user_id = p.user_id
  WHERE u.company_id = $1::uuid AND u.deleted_at IS NULL AND p.deleted_at IS NULL
  UNION
  SELECT CASE UPPER(s.contribution_type) WHEN 'PT' THEN 'ptStates' ELSE 'lwfStates' END,
    NULLIF(TRIM(s.type_settings ->> 'state'), ''), s.payroll_pay_group_id::text
  FROM payroll_contribution_setting s
  WHERE s.organization_id = $1::uuid AND UPPER(s.contribution_type) IN ('PT', 'LWF') AND s.deleted_at IS NULL
  UNION
  SELECT 'ptEstablishments', NULLIF(TRIM(s.type_settings ->> 'establishment_id'), ''), s.payroll_pay_group_id::text
  FROM payroll_contribution_setting s
  WHERE s.organization_id = $1::uuid AND UPPER(s.contribution_type) = 'PT' AND s.deleted_at IS NULL
  UNION
  SELECT 'ptEstablishments', COALESCE(NULLIF(TRIM(f.establishment_id), ''), NULLIF(TRIM(f.registration_number), '')),
    f.payroll_pay_group_id::text
  FROM payroll_statutory_filing_detail f
  WHERE f.organization_id = $1::uuid AND UPPER(f.filing_type) = 'PT' AND f.deleted_at IS NULL
  UNION
  SELECT k.kind, NULLIF(TRIM(a.state), ''), up.payroll_pay_group_id::text
  FROM (VALUES ('ptStates'), ('lwfStates')) k(kind)
  CROSS JOIN "user" u
  JOIN job_details j ON j.user_id = u.user_id AND j.deleted_at IS NULL
  JOIN hrms_address a ON a.id = j.work_location_id
  LEFT JOIN user_payroll up ON up.user_id = u.user_id AND up.deleted_at IS NULL
  WHERE u.company_id = $1::uuid AND u.deleted_at IS NULL
) x
WHERE x.value IS NOT NULL
ORDER BY 1, 2, 3`;
