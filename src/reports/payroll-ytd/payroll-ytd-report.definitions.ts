/**
 * Payroll > Reports > YTD Reports, on the payroll run report engine. Every
 * figure comes from finalized payroll in the From / To month range (latest
 * finalized calculation per employee, pay group, month and run).
 */
import type { PayrollRunFilterKey } from '../payroll-run/dto/payroll-run-report.dto';
import type {
  PayrollRunReportDefinition,
  RunColumn,
  RunRowData,
  RunSourceContext,
  RunStaticColumn,
} from '../payroll-run/dto/payroll-run-report-definition.dto';
import {
  BY_EMPLOYEE,
  CALC_JSON,
  COMPONENTS,
  DATE_OF_JOINING,
  EMPLOYEE,
  GROSS_TO_NET,
  ORG,
  ORG_FILTERS,
  PAN,
  PAYABLE_UNITS,
  PAYROLL_MONTH,
  PAY_GROUP,
  PF_EMPLOYEE,
  PF_EMPLOYER,
  INCOME_TAX,
  XLSX,
  amount,
  employeeCalcs,
  money,
  periodIndex,
  periodLabel,
  text,
} from '../payroll-run/payroll-run-report.definitions';
import { PayrollYtdReportType } from './dto/payroll-ytd-report.dto';

const RANGE: PayrollRunFilterKey[] = [
  'pay_group_ids',
  'from_year',
  'from_month',
  'to_year',
  'to_month',
];
const BASE: RunColumn[] = [...EMPLOYEE, DATE_OF_JOINING, PAY_GROUP, ...ORG];

/** One row per employee with finalized payroll in the range. */
const perEmployee = (ctx: RunSourceContext) =>
  employeeCalcs(ctx, ctx.filters.from!, ctx.filters.to!);

/** One row per employee and payroll month of the range. */
const perMonth = (ctx: RunSourceContext) =>
  `SELECT k.user_id, MAX(k.pay_group_id) AS pay_group_id, k.payroll_year, k.payroll_month,
  jsonb_agg(${CALC_JSON('k')} ORDER BY k.calc_id) AS calcs
FROM (${ctx.calcs({ from: periodIndex(ctx.filters.from!), to: periodIndex(ctx.filters.to!) })}) k
GROUP BY k.user_id, k.payroll_year, k.payroll_month`;

/** The payroll months the row covers ("Jan 2026, Feb 2026"). */
const DETAILS: RunStaticColumn = {
  key: 'details',
  label: 'Details',
  kind: 'text',
  value: (row: RunRowData) => {
    const calcs = Array.isArray(row.src.calcs) ? (row.src.calcs as { period?: unknown }[]) : [];
    const periods = [...new Set(calcs.map((calc) => Number(calc?.period)))]
      .filter(Number.isFinite)
      .sort((a, b) => a - b);
    return periods.length
      ? periods
          .map((p) => periodLabel({ year: Math.floor(p / 12), month: (p % 12) + 1 }))
          .join(', ')
      : null;
  },
};

const GROSS_TOTAL = (label: string) =>
  money(
    'gross_total',
    label,
    amount((a) => a.gross_a),
  );
const T = PayrollYtdReportType;
const common = {
  output: 'view' as const,
  requiredFilters: RANGE,
  orderBy: BY_EMPLOYEE,
  formats: XLSX,
};

const definitions: PayrollRunReportDefinition[] = [
  {
    ...common,
    type: T.GROSS,
    title: 'All Employee Gross YTD Report',
    description: 'View employees Gross YTD report for the selected month range.',
    filenameBase: 'gross-ytd-report',
    filters: [...RANGE, ...ORG_FILTERS],
    columns: [
      ...BASE,
      GROSS_TOTAL('GROSS TOTAL'),
      { months: [{ suffix: '', label: '', value: (a) => a.gross_a }] },
    ],
    source: perEmployee,
  },
  {
    ...common,
    type: T.PF,
    title: 'All Employee PF YTD Report',
    description: 'View PF contribution YTD report for the selected month range.',
    filenameBase: 'pf-ytd-report',
    filters: [...RANGE, ...ORG_FILTERS],
    columns: [
      ...BASE,
      money(
        'pf_employee_total',
        'PF Employee TOTAL',
        amount((a) => a.pf_employee),
      ),
      money(
        'pf_employer_total',
        'PF Employer TOTAL',
        amount((a) => a.pf_employer),
      ),
      {
        months: [
          { suffix: '_pf_employee', label: ' PF Employee', value: (a) => a.pf_employee },
          { suffix: '_pf_employer', label: ' PF Employer', value: (a) => a.pf_employer },
        ],
      },
    ],
    source: perEmployee,
  },
  {
    ...common,
    type: T.SALARY,
    title: 'All Employee Salary YTD Report',
    description: 'View employees salary/component wise YTD report for the selected month range.',
    filenameBase: 'salary-ytd-report',
    filters: ['country', ...RANGE, ...ORG_FILTERS],
    columns: [...BASE, COMPONENTS, PF_EMPLOYEE, PF_EMPLOYER, INCOME_TAX, DETAILS],
    source: perEmployee,
  },
  {
    ...common,
    type: T.TDS,
    title: 'All Employee TDS YTD Report',
    description: 'View employees TDS YTD report for the selected month range.',
    filenameBase: 'tds-ytd-report',
    filters: [...RANGE, ...ORG_FILTERS],
    columns: [
      ...BASE,
      money(
        'total_tds',
        'TOTAL TDS',
        amount((a) => a.total_income_tax),
      ),
      { months: [{ suffix: '', label: '', value: (a) => a.total_income_tax }] },
    ],
    source: perEmployee,
  },
  {
    ...common,
    type: T.MONTH_ON_MONTH,
    title: 'All Employees Month-on-Month YTD Report',
    description: 'View employees month-on-month YTD report for the selected month range.',
    filenameBase: 'month-on-month-ytd-report',
    filters: [...RANGE, ...ORG_FILTERS],
    columns: [
      ...BASE,
      PAN,
      text('uan', 'UAN', 'fin.uan'),
      text('payment_mode', 'Payment Mode', 'fin.payment_mode'),
      text('bank_name', 'Bank Name', 'fin.bank_name'),
      text('account_number', 'Account Number', 'fin.account_number'),
      text('ifsc_code', 'IFSC code', 'fin.ifsc_code'),
      PAYROLL_MONTH,
      PAYABLE_UNITS,
      GROSS_TOTAL('Gross Total'),
      // Keka shows PF - Employer right after PF Employee in this report.
      ...GROSS_TO_NET.flatMap((column) =>
        column === PF_EMPLOYEE ? [column, PF_EMPLOYER] : [column],
      ),
    ],
    source: perMonth,
    financial: true,
    orderBy: `${BY_EMPLOYEE}, src.payroll_year, src.payroll_month`,
  },
];

export const PAYROLL_YTD_REPORT_DEFINITIONS: ReadonlyMap<string, PayrollRunReportDefinition> =
  new Map(definitions.map((definition) => [definition.type, definition]));
