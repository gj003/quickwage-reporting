/**
 * Payroll > Reports > ESI Statutory Forms, on the payroll run report engine.
 * Sources:
 *
 * - finalized payroll of the month: ESI gross, the employee / employer ESI
 *   actually deducted (taxAndStat.effective.esiEmployee / esiEmployer), pay
 *   days, payroll type;
 * - payroll_run_input ESI_OVERRIDE rows (employee_override_amount /
 *   employer_override_amount) with the month's regular ESI
 *   (taxAndStat.regular);
 * - user_payroll: ESI (insurance) number, ESI eligibility and the employer ESI
 *   code; exits for the last working day.
 *
 * The establishment of an employee is the first of: user_payroll's employer
 * ESI number, the pay group's ESI setting (type_settings.establishment_id),
 * its ESI filing detail (establishment id, else registration number).
 */
import type { PayrollRunFilterKey } from '../payroll-run/dto/payroll-run-report.dto';
import type {
  PayrollRunReportDefinition,
  RunRowData,
  RunSourceContext,
  RunStaticColumn,
} from '../payroll-run/dto/payroll-run-report-definition.dto';
import {
  BY_EMPLOYEE,
  DEPARTMENT,
  EMPLOYEE,
  EMPLOYEE_NUMBER,
  EMPLOYEE_USER_ID,
  JOB_TITLE,
  LOCATION,
  PAYROLL_TYPE,
  SUB_DEPARTMENT,
  jsonNumber,
  text,
} from '../payroll-run/payroll-run-report.definitions';
import type { ReportFormat } from '../report.types';
import { perEmployee, perRun, tabWhere } from '../pf-statutory/pf-statutory-report.definitions';
import { EsiStatutoryReportType as T } from './dto/esi-statutory-report.dto';

/** ESI wage ceiling for coverage (monthly gross). */
export const ESI_WAGE_CEILING = 21000;

// --- SQL sources -----------------------------------------------------------------------

/** ESI membership and establishment of a user in a pay group. */
const esiJoin = (payGroup: string, user: string) => `
LEFT JOIN LATERAL (
  SELECT NULLIF(TRIM(up.esi_number), '') AS esi_number, COALESCE(up.esi_eligible, false) AS esi_eligible,
    up.monthly_salary, up.annual_salary,
    COALESCE(NULLIF(TRIM(up.employer_esi_number), ''), NULLIF(TRIM(cs.type_settings ->> 'establishment_id'), ''),
      NULLIF(TRIM(fd.establishment_id), ''), NULLIF(TRIM(fd.registration_number), '')) AS establishment
  FROM (SELECT 1) one
  LEFT JOIN LATERAL (
    SELECT p.* FROM user_payroll p WHERE p.user_id = ${user} AND p.deleted_at IS NULL
    ORDER BY p.updated_at DESC LIMIT 1
  ) up ON TRUE
  LEFT JOIN LATERAL (
    SELECT s.type_settings FROM payroll_contribution_setting s
    WHERE s.organization_id = $1::uuid AND s.payroll_pay_group_id::text = ${payGroup}
      AND UPPER(s.contribution_type) = 'ESI' AND s.deleted_at IS NULL AND s.status = 'active'
    ORDER BY s.is_enabled DESC, s.updated_at DESC LIMIT 1
  ) cs ON TRUE
  LEFT JOIN LATERAL (
    SELECT f.establishment_id, f.registration_number FROM payroll_statutory_filing_detail f
    WHERE f.organization_id = $1::uuid AND f.payroll_pay_group_id::text = ${payGroup}
      AND UPPER(f.filing_type) = 'ESI' AND f.deleted_at IS NULL
    ORDER BY f.updated_at DESC LIMIT 1
  ) fd ON TRUE
) esi ON TRUE`;

/** Some calculation of the array deducted ESI (employee or employer). */
const ESI_PAID = (calcs: string) =>
  `EXISTS (SELECT 1 FROM jsonb_array_elements(${calcs}) ec
    WHERE ${jsonNumber("ec #> '{calculation_json,taxAndStat,effective,esiEmployee}'")}
      + ${jsonNumber("ec #> '{calculation_json,taxAndStat,effective,esiEmployer}'")} > 0)`;

/** The base rows with ESI membership, of the selected establishment, with extra conditions. */
function withEsi(ctx: RunSourceContext, base: string, where: string[] = []): string {
  const all = [...where];
  if (ctx.filters.establishment_id)
    all.push(`esi.establishment = ${ctx.bind(ctx.filters.establishment_id)}`);
  return `SELECT b.*, esi.*
FROM (${base}) b${esiJoin('b.pay_group_id', 'b.user_id')}${all.length ? `\nWHERE ${all.join('\n  AND ')}` : ''}`;
}

/** A text from JSON as a number (null when it is not one). */
const jsonAmount = (expr: string) =>
  `CASE WHEN (${expr}) ~ '^-?[0-9]+(\\.[0-9]+)?$' THEN (${expr})::numeric END`;

/** ESI overrides of the financial year with the month's finalized gross and regular ESI. */
const overrides = (ctx: RunSourceContext) => {
  const fy = ctx.filters.financial_year!;
  const start = `${fy.from.year}-04-01`;
  const end = `${fy.to.year}-03-31`;
  return withEsi(
    ctx,
    `SELECT i.employee_id AS user_id, i.pay_group_id::text AS pay_group_id, i.run_start_date,
  i.comment, c.gross_earnings,
  COALESCE(${jsonAmount("i.details ->> 'employee_override_amount'")}, i.amount) AS employee_override,
  ${jsonAmount("i.details ->> 'employer_override_amount'")} AS employer_override,
  ${jsonNumber("c.regular -> 'esiEmployee'")} AS employee_regular,
  ${jsonNumber("c.regular -> 'esiEmployer'")} AS employer_regular
FROM payroll_run_input i
LEFT JOIN LATERAL (
  SELECT c.gross_earnings, c.calculation_json #> '{taxAndStat,regular}' AS regular
  FROM payroll_employee_calculations c
  WHERE c.organization_id = $1::uuid AND c.employee_id = i.employee_id AND c.deleted_at IS NULL
    AND c.status = 'FINALIZED' AND c.run_start_date = i.run_start_date
  ORDER BY c.created_at DESC LIMIT 1
) c ON TRUE
WHERE i.organization_id = $1::uuid AND i.section = 'ESI_OVERRIDE' AND i.deleted_at IS NULL
  AND COALESCE(i.status, 'ACTIVE') = 'ACTIVE'
  AND i.run_start_date BETWEEN ${ctx.bind(start)}::date AND ${ctx.bind(end)}::date
  AND ${ctx.payGroupMatch('i.pay_group_id::text')}`,
  );
};

// --- Columns ---------------------------------------------------------------------------

const money = (key: string, label: string, value: (row: RunRowData) => number | null) =>
  ({
    key,
    label,
    kind: 'money',
    value: (row: RunRowData) => {
      const v = value(row);
      return v === null ? null : Math.round(v);
    },
  }) as RunStaticColumn;
const count = (key: string, label: string, value: (row: RunRowData) => number | null) =>
  ({ key, label, kind: 'number', value }) as RunStaticColumn;
const computed = (key: string, label: string, value: (row: RunRowData) => string | null) =>
  ({ key, label, kind: 'text', value }) as RunStaticColumn;
const sqlMoney = (key: string, label: string, sql: string): RunStaticColumn => ({
  key,
  label,
  kind: 'money',
  sql,
});

const ESI_NUMBER = (key: string, label: string) => text(key, label, 'src.esi_number');
const PAY_DAYS = count('pay_days', 'Pay Days', (r) => r.a.payable_units);
const EMPLOYEE_SHARE = (key: string, label: string) => money(key, label, (r) => r.a.esi_employee);
const EMPLOYER_SHARE = (key: string, label: string) => money(key, label, (r) => r.a.esi_employer);

/** The exit date when the employee left in the selected month. */
const leftInMonth = (row: RunRowData): string | null => {
  const p = row.filters.period;
  if (!row.exited || !p) return null;
  return row.exited.slice(0, 7) === `${p.year}-${String(p.month).padStart(2, '0')}`
    ? row.exited
    : null;
};
/** ESIC reason codes for zero working days: Left Service, else Without Reason. */
const zeroDaysReason = (row: RunRowData) =>
  leftInMonth(row) ? 'Left Service' : (row.a.payable_units ?? 0) <= 0 ? 'Without Reason' : null;

// --- Definitions -----------------------------------------------------------------------

const EST_MONTH: PayrollRunFilterKey[] = ['pay_group_ids', 'year', 'month', 'establishment_id'];
const LIST: PayrollRunFilterKey[] = ['search', 'column_filters'];
const XLSX_PDF: ReportFormat[] = ['xlsx', 'pdf'];
const grid = { output: 'view' as const, formats: XLSX_PDF, orderBy: BY_EMPLOYEE };
const BY_RUN = `${BY_EMPLOYEE}, src.calc_id`;

const definitions: PayrollRunReportDefinition[] = [
  {
    output: 'download',
    formats: ['pdf', 'xlsx'],
    schedulable: false,
    orderBy: BY_EMPLOYEE,
    type: T.CONTRIBUTION_REGISTER,
    title: 'Contribution Register (Form 5)',
    description: 'Generate Form V - Contribution Register for the selected month.',
    filenameBase: 'esi-form-5-contribution-register',
    filters: [
      ...EST_MONTH,
      'cost_center_ids',
      'business_unit_ids',
      'department_ids',
      'location_ids',
      ...LIST,
    ],
    requiredFilters: EST_MONTH,
    columns: [
      {
        key: 'sl_no',
        label: 'Sl. No',
        kind: 'number',
        sql: `ROW_NUMBER() OVER (ORDER BY ${BY_EMPLOYEE})`,
      },
      ESI_NUMBER('insurance_no', 'Insurance No.'),
      text('name_of_insured_person', 'Name of insured person', 'e.employee_name'),
      count('days_paid', 'Days paid', (r) => r.a.payable_units),
      money('total_wages', 'Total wages', (r) => r.a.gross_a),
      EMPLOYEE_SHARE('employee_contribution_deducted', 'Employee contribution deducted'),
      {
        key: 'average_daily_wages',
        label: 'Average daily wages',
        kind: 'money',
        value: (r) => {
          const days = r.a.payable_units ?? 0;
          return days > 0 ? Math.round((r.a.gross_a / days) * 100) / 100 : null;
        },
      },
      computed('continues_within_insurance_ceiling', 'Continues within insurance ceiling', (r) =>
        r.a.gross_a <= ESI_WAGE_CEILING ? 'Yes' : 'No',
      ),
      text('dispensary', 'Dispensary', 'NULL::text'),
      computed('remarks', 'Remarks', (r) => {
        const left = leftInMonth(r);
        return left ? `Left service on ${left}` : null;
      }),
    ],
    source: (ctx) => {
      const p = ctx.filters.period!;
      return withEsi(ctx, perEmployee(ctx, p, p), [ESI_PAID('b.calcs')]);
    },
  },
  {
    ...grid,
    type: T.MONTHLY_RETURN,
    title: 'ESI Monthly Return (Electronic)',
    description: 'View and generate ESI monthly return to be filed with ESI Office.',
    filenameBase: 'esi-monthly-return',
    filters: [...EST_MONTH, 'payroll_tab', ...LIST],
    requiredFilters: EST_MONTH,
    columns: [
      EMPLOYEE_NUMBER,
      ESI_NUMBER('ip_number', 'IP Number'),
      text('ip_name', 'IP Name', 'e.employee_name'),
      { ...EMPLOYEE_USER_ID, detailOf: 'ip_name' },
      PAY_DAYS,
      money('total_monthly_wages', 'Total Monthly Wages', (r) => r.a.gross_a),
      computed('reason_for_zero_working_days', 'Reason For Zero Working Days', zeroDaysReason),
      {
        key: 'last_working_day',
        label: 'Last Working Day',
        kind: 'date',
        value: leftInMonth,
      },
    ],
    source: (ctx) => {
      const p = ctx.filters.period!;
      return withEsi(ctx, perEmployee(ctx, p, p, tabWhere(ctx)), [
        `(${ESI_PAID('b.calcs')} OR esi.esi_number IS NOT NULL OR esi.esi_eligible)`,
      ]);
    },
  },
  {
    ...grid,
    formats: ['xlsx'],
    type: T.MONTHLY_STATEMENT,
    title: 'ESI Monthly Statement',
    description: 'View ESI Monthly Statement for the selected month.',
    filenameBase: 'esi-monthly-statement',
    filters: [...EST_MONTH, 'location_ids', ...LIST],
    requiredFilters: EST_MONTH,
    orderBy: BY_RUN,
    columns: [
      ...EMPLOYEE,
      ESI_NUMBER('insurance_number', 'Insurance Number'),
      LOCATION,
      PAYROLL_TYPE,
      EMPLOYEE_SHARE('employee_share', 'Employee Share'),
      EMPLOYER_SHARE('employer_share', 'Employer Share'),
      money('esi_gross', 'ESI Gross', (r) => r.a.gross_a),
    ],
    totals: {
      total_employee_share: 'employee_share',
      total_employer_share: 'employer_share',
      total_esi_gross: 'esi_gross',
    },
    source: (ctx) => withEsi(ctx, perRun(ctx), [ESI_PAID('b.calcs')]),
  },
  {
    ...grid,
    type: T.OVERRIDES,
    title: 'ESI Overrides',
    description: "View employees' ESI override report.",
    filenameBase: 'esi-overrides',
    filters: [
      'pay_group_ids',
      'financial_year',
      'establishment_id',
      'job_title_ids',
      'cost_center_ids',
      'business_unit_ids',
      'department_ids',
      'location_ids',
      ...LIST,
    ],
    requiredFilters: ['pay_group_ids', 'financial_year', 'establishment_id'],
    orderBy: `${BY_EMPLOYEE}, src.run_start_date`,
    columns: [
      ...EMPLOYEE,
      JOB_TITLE,
      DEPARTMENT,
      SUB_DEPARTMENT,
      LOCATION,
      sqlMoney(
        'monthly_gross_salary',
        'Monthly Gross Salary',
        'ROUND(COALESCE(src.gross_earnings, src.monthly_salary, src.annual_salary / 12))',
      ),
      sqlMoney('employee_regular_esi', 'Employee Regular ESI', 'ROUND(src.employee_regular)'),
      sqlMoney('employer_regular_esi', 'Employer Regular ESI', 'ROUND(src.employer_regular)'),
      sqlMoney('employee_esi_override', 'Employee ESI Override', 'src.employee_override'),
      sqlMoney('employer_esi_override', 'Employer ESI Override', 'src.employer_override'),
      text('override_month', 'Override Month', `to_char(src.run_start_date, 'Mon YYYY')`),
      text('comment', 'Comment', 'src.comment'),
    ],
    source: (ctx) => overrides(ctx),
  },
  {
    ...grid,
    type: T.SUMMARY,
    title: 'ESI Summary Report',
    description: 'View monthly ESI summary information for the selected month.',
    filenameBase: 'esi-summary-report',
    filters: [...EST_MONTH, 'job_title_ids', 'department_ids', 'location_ids', ...LIST],
    requiredFilters: EST_MONTH,
    orderBy: BY_RUN,
    columns: [
      ...EMPLOYEE,
      JOB_TITLE,
      DEPARTMENT,
      SUB_DEPARTMENT,
      LOCATION,
      ESI_NUMBER('esi_number', 'ESI Number'),
      PAYROLL_TYPE,
      PAY_DAYS,
      EMPLOYEE_SHARE('employee_esi_share', 'Employee ESI Share'),
      EMPLOYER_SHARE('employer_esi_share', 'Employer ESI Share'),
    ],
    source: (ctx) => withEsi(ctx, perRun(ctx), [ESI_PAID('b.calcs')]),
  },
];

export const ESI_STATUTORY_REPORT_DEFINITIONS: ReadonlyMap<string, PayrollRunReportDefinition> =
  new Map(definitions.map((definition) => [definition.type, definition]));

/** Establishment ID dropdown: the company's ESI establishments, per pay group. */
export const ESI_ESTABLISHMENTS_SQL = `
SELECT DISTINCT x.establishment AS id, x.pay_group_id
FROM (
  SELECT NULLIF(TRIM(p.employer_esi_number), '') AS establishment, p.payroll_pay_group_id::text AS pay_group_id
  FROM user_payroll p JOIN "user" u ON u.user_id = p.user_id
  WHERE u.company_id = $1::uuid AND u.deleted_at IS NULL AND p.deleted_at IS NULL
  UNION
  SELECT NULLIF(TRIM(s.type_settings ->> 'establishment_id'), ''), s.payroll_pay_group_id::text
  FROM payroll_contribution_setting s
  WHERE s.organization_id = $1::uuid AND UPPER(s.contribution_type) = 'ESI' AND s.deleted_at IS NULL
  UNION
  SELECT COALESCE(NULLIF(TRIM(f.establishment_id), ''), NULLIF(TRIM(f.registration_number), '')),
    f.payroll_pay_group_id::text
  FROM payroll_statutory_filing_detail f
  WHERE f.organization_id = $1::uuid AND UPPER(f.filing_type) = 'ESI' AND f.deleted_at IS NULL
) x
WHERE x.establishment IS NOT NULL
ORDER BY 1, 2`;
