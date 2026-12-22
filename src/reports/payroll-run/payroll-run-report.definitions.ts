/**
 * Payroll > Reports > Payroll Run Reports: the reports HRMS has data for, as
 * definitions (filters, columns, SQL source), and the ones it has not.
 *
 * Every figure comes from finalized payroll (payroll_employee_calculations
 * with status FINALIZED; "any finalized payroll month" in Keka), except the
 * payroll status reports (any status), Shift Allowance (run inputs of a
 * finalized month) and Earned Bonus (employee_bonus).
 */
import type { ReportFormat } from '../report.types';
import { NotFoundException } from '@nestjs/common';
import { displayName } from '../payroll/payroll-report.service';
import { PayrollRunReportType, type PayrollRunFilterKey } from './dto/payroll-run-report.dto';
import {
  isComponentSlot,
  isMonthSlot,
  type ParsedRunFilters,
  type PayrollRunReportDefinition,
  type RunColumn,
  type RunPeriod,
  type RunRowData,
  type RunSourceContext,
  type RunStaticColumn,
  type RunSummaryContext,
  type UnavailablePayrollRunReport,
} from './dto/payroll-run-report-definition.dto';
import {
  contributionsB,
  deductionsC,
  outsideG,
  round2,
  totalCost,
  type RunAmounts,
  type RunLine,
} from './payroll-run-report.amounts';
import { normaliseCode } from '../payroll/payroll-report.query';

export const NOT_AVAILABLE = 'Not Available';
const MONTH_NAMES = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
];

/** Payroll month index used in SQL: year * 12 + month - 1. */
export const periodIndex = (p: RunPeriod) => p.year * 12 + p.month - 1;
/** "Mar 2026". */
export const periodLabel = (p: RunPeriod | undefined) =>
  p ? `${MONTH_NAMES[p.month - 1]} ${p.year}` : '';
const firstDay = (p: RunPeriod) => `${p.year}-${String(p.month).padStart(2, '0')}-01`;
const lastDay = (p: RunPeriod) => {
  const d = new Date(Date.UTC(p.year, p.month, 0));
  return d.toISOString().slice(0, 10);
};
const previous = (p: RunPeriod): RunPeriod =>
  p.month === 1 ? { year: p.year - 1, month: 12 } : { year: p.year, month: p.month - 1 };

// --- SQL fragments -----------------------------------------------------------------

/** Payroll Type as Keka shows it. */
export const TYPE_LABEL = (k: string) =>
  `CASE WHEN ${k}.payroll_type = 'FNF' THEN 'Full & Final Settlement' WHEN ${k}.run_type = 'OFF_CYCLE' THEN 'Off Cycle' ELSE 'Regular' END`;

/**
 * The calculation as JSON for TypeScript, without the bulky run input (only
 * the annual CTC and F&F records are needed).
 */
export const CALC_JSON = (k: string) => `jsonb_build_object(
  'period', ${k}.period,
  'payroll_type', ${k}.payroll_type,
  'gross_earnings', ${k}.gross_earnings,
  'total_deductions', ${k}.total_deductions,
  'net_pay', ${k}.net_pay,
  'employer_contributions', ${k}.employer_contributions,
  'component_breakup', ${k}.component_breakup,
  'calculation_json', jsonb_build_object(
    'taxAndStat', ${k}.calculation_json -> 'taxAndStat',
    'attendance', ${k}.calculation_json -> 'attendance',
    'bonus_payout', ${k}.calculation_json -> 'bonus_payout',
    'overtime_earning', ${k}.calculation_json -> 'overtime_earning',
    'expense_reimbursement', ${k}.calculation_json -> 'expense_reimbursement',
    'travel_reimbursement', ${k}.calculation_json -> 'travel_reimbursement',
    'reimbursement_amount', ${k}.calculation_json -> 'reimbursement_amount',
    'loan_recovery', ${k}.calculation_json -> 'loan_recovery',
    'asset_recovery', ${k}.calculation_json -> 'asset_recovery',
    'attendance_penalty', ${k}.calculation_json -> 'attendance_penalty',
    'input', jsonb_build_object(
      'employee', jsonb_build_object('annual_ctc', ${k}.calculation_json #> '{input,employee,annual_ctc}'),
      'fnf', ${k}.calculation_json #> '{input,fnf}')))`;

/** Breakup lines of a calculation (empty when not an array). */
const LINES = (k: string) =>
  `jsonb_array_elements(CASE WHEN jsonb_typeof(${k}.component_breakup) = 'array' THEN ${k}.component_breakup ELSE '[]'::jsonb END)`;

const hasLine = (k: string, likePattern: string) =>
  `EXISTS (SELECT 1 FROM ${LINES(k)} line WHERE line ->> 'component_code' LIKE '${likePattern}')`;

/** A JSON number as numeric (0 when absent or not a number). */
export const jsonNumber = (expr: string) =>
  `CASE WHEN jsonb_typeof(${expr}) = 'number' THEN (${expr} #>> '{}')::numeric ELSE 0 END`;

const MONTH_LABEL_SQL = `to_char(make_date(src.payroll_year, src.payroll_month, 1), 'Mon YYYY')`;

/** One row per finalized calculation of the month (Payroll Type per run). */
export const monthCalcs = (ctx: RunSourceContext, extraWhere = '') =>
  `SELECT k.user_id, k.pay_group_id, k.payroll_year, k.payroll_month, k.calc_id,
  ${TYPE_LABEL('k')} AS payroll_type_label,
  jsonb_build_array(${CALC_JSON('k')}) AS calcs
FROM (${ctx.calcs([periodIndex(ctx.filters.period!)])}) k${extraWhere ? `\nWHERE ${extraWhere}` : ''}`;

/** One row per employee, summing the finalized calculations of the months. */
export const employeeCalcs = (ctx: RunSourceContext, from: RunPeriod, to: RunPeriod) =>
  `SELECT k.user_id, MAX(k.pay_group_id) AS pay_group_id,
  string_agg(DISTINCT ${TYPE_LABEL('k')}, ', ') AS payroll_type_label,
  jsonb_agg(${CALC_JSON('k')} ORDER BY k.period) AS calcs
FROM (${ctx.calcs({ from: periodIndex(from), to: periodIndex(to) })}) k
GROUP BY k.user_id`;

/** Per employee, the finalized calculations of month one and month two. */
const compareCalcs = (ctx: RunSourceContext) => {
  const one = periodIndex(ctx.filters.one!);
  const two = periodIndex(ctx.filters.two!);
  return `SELECT k.user_id, MAX(k.pay_group_id) AS pay_group_id,
  COALESCE(jsonb_agg(${CALC_JSON('k')}) FILTER (WHERE k.period = ${one}), '[]'::jsonb) AS calcs,
  COALESCE(jsonb_agg(${CALC_JSON('k')}) FILTER (WHERE k.period = ${two}), '[]'::jsonb) AS calcs_two
FROM (${ctx.calcs([one, two])}) k
GROUP BY k.user_id`;
};

/** Finalized employees of a month (regular and off-cycle). */
const processed = (ctx: RunSourceContext, p: RunPeriod) =>
  `SELECT k.user_id, MAX(k.pay_group_id) AS pay_group_id FROM (${ctx.calcs([periodIndex(p)])}) k GROUP BY k.user_id`;

/** Payroll status of employees picked by `who` (users of e with a condition on e / ex). */
const statusOf = (ctx: RunSourceContext, who: string) => {
  const p = ctx.filters.period!;
  return `SELECT x.user_id, COALESCE(s.pay_group_id, x.pay_group_id) AS pay_group_id,
  ${p.year} AS payroll_year, ${p.month} AS payroll_month,
  s.status AS calc_status, s.reason_raw
FROM (SELECT e.user_id, e.pay_group_id FROM e JOIN ex ON ex.user_id = e.user_id WHERE ${who}) x
LEFT JOIN (${ctx.statusCalcs([periodIndex(p)])}) s ON s.user_id = x.user_id
WHERE ${ctx.payGroupMatch('COALESCE(s.pay_group_id, x.pay_group_id)')}`;
};

// --- Columns ----------------------------------------------------------------------

type Extra = Partial<RunStaticColumn>;
export const text = (
  key: string,
  label: string,
  sql: string,
  extra: Extra = {},
): RunStaticColumn => ({
  key,
  label,
  kind: 'text',
  sql,
  ...extra,
});
export const date = (
  key: string,
  label: string,
  sql: string,
  extra: Extra = {},
): RunStaticColumn => ({
  key,
  label,
  kind: 'date',
  sql,
  ...extra,
});
export const money = (
  key: string,
  label: string,
  value: (row: RunRowData) => number | null,
  extra: Extra = {},
): RunStaticColumn => ({
  key,
  label,
  kind: 'money',
  value: (row) => {
    const v = value(row);
    return v === null ? null : round2(v);
  },
  ...extra,
});
export const number = (
  key: string,
  label: string,
  value: (row: RunRowData) => number | null,
  extra: Extra = {},
): RunStaticColumn => ({
  key,
  label,
  kind: 'number',
  value: (row) => {
    const v = value(row);
    return v === null ? null : round2(v);
  },
  ...extra,
});
const computedText = (
  key: string,
  label: string,
  value: (row: RunRowData) => string | null,
  extra: Extra = {},
): RunStaticColumn => ({ key, label, kind: 'text', value, ...extra });
const sqlMoney = (key: string, label: string, sql: string, extra: Extra = {}): RunStaticColumn => ({
  key,
  label,
  kind: 'money',
  sql,
  ...extra,
});

export const COMPONENTS: RunColumn = { components: true };

export const EMPLOYEE_NUMBER = text('employee_number', 'Employee Number', 'e.employee_number');
export const EMPLOYEE_NAME = text('employee_name', 'Employee Name', 'e.employee_name');
export const EMPLOYEE_USER_ID = text('employee_user_id', 'Employee User Id', 'e.user_id::text', {
  detailOf: 'employee_name',
});
export const EMPLOYEE = [EMPLOYEE_NUMBER, EMPLOYEE_NAME, EMPLOYEE_USER_ID];
export const DATE_OF_JOINING = date('date_of_joining', 'Date of joining', 'e.date_of_joining');
export const PAY_GROUP = text(
  'pay_group',
  'Pay Group',
  'COALESCE(rpg.pay_group_name, e.pay_group)',
);
export const EMPLOYMENT_STATUS = text(
  'employment_status',
  'Employment Status',
  "CASE e.employment_bucket WHEN 'RELIEVED' THEN 'Relieved' ELSE 'Working' END",
);
export const WORKER_TYPE = text('worker_type', 'Worker Type', 'e.worker_type');
export const JOB_TITLE = text('job_title', 'Job Title', 'e.job_title');
export const DEPARTMENT = text('department', 'Department', 'e.department');
export const SUB_DEPARTMENT = text('sub_department', 'Sub Department', 'NULL::text', {
  fallback: NOT_AVAILABLE,
});
export const LOCATION = text('location', 'Location', 'e.location');
export const BUSINESS_UNIT = text('business_unit', 'Business Unit', 'e.business_unit');
export const COST_CENTER = text('cost_center', 'Cost Center', 'e.cost_center');
export const ORG = [
  EMPLOYMENT_STATUS,
  WORKER_TYPE,
  JOB_TITLE,
  DEPARTMENT,
  SUB_DEPARTMENT,
  LOCATION,
  BUSINESS_UNIT,
  COST_CENTER,
];
const ORG_NO_STATUS = [JOB_TITLE, DEPARTMENT, SUB_DEPARTMENT, LOCATION, BUSINESS_UNIT, COST_CENTER];
const GENDER = text('gender', 'Gender', 'ex.gender');
const DATE_OF_BIRTH = date('date_of_birth', 'Date of birth', 'ex.date_of_birth');
export const PAN = text('pan_number', 'PAN Number', 'ex.pan_number');
const DESIGNATION = text('designation', 'Designation', 'e.job_title');
export const PAYROLL_MONTH = text('payroll_month', 'Payroll Month', MONTH_LABEL_SQL);
export const PAYROLL_TYPE = text('payroll_type', 'Payroll Type', 'src.payroll_type_label');
const LEGAL_ENTITY = text('legal_entity', 'Legal Entity', 'le.registered_company_name');
const COUNTRY = text('country', 'Country', 'UPPER(rpg.country_code)', {
  format: (value) =>
    typeof value === 'string' && value ? displayName('region', value) : (value ?? null),
});

// Money from the calculations (A = gross, B = employee contributions, C = other deductions).
const A = (row: RunRowData) => row.a;
export const amount = (pick: (a: RunAmounts) => number) => (row: RunRowData) => pick(A(row));
export const PAYABLE_UNITS = number('payable_units', 'Payable Units', (r) => r.a.payable_units);
const LOP_DAYS = number('lop_days', 'LOP Days', (r) => r.a.lop_days);
const LOP_REVERSAL_DAYS = number(
  'lop_reversal_days',
  'LOP Reversal Days',
  (r) => r.a.lop_reversal_days,
);
const REMUNERATION = money(
  'remuneration_amount',
  'Remuneration Amount',
  (r) => r.a.remuneration_amount,
);
const OTHER_EARNINGS = money(
  'other_earnings',
  'Other Earnings',
  amount((a) => a.other_earnings),
  {
    hidden: true,
  },
);
const ONE_TIME_PAYMENTS = money(
  'one_time_payments',
  'One Time Payments',
  amount((a) => a.one_time_payments),
);
export const ARREARS = money(
  'arrears',
  'Arrears',
  amount((a) => a.arrears),
);
export const GROSS = money(
  'gross_a',
  'Gross(A)',
  amount((a) => a.gross_a),
);
export const PF_EMPLOYEE = money(
  'pf_employee',
  'PF Employee',
  amount((a) => a.pf_employee),
);
const ESI_EMPLOYEE = money(
  'esi_employee',
  'ESI Employee',
  amount((a) => a.esi_employee),
  {
    hidden: true,
  },
);
const PT = money(
  'professional_tax',
  'Professional Tax',
  amount((a) => a.professional_tax),
  {
    hidden: true,
  },
);
const LWF_EMPLOYEE = money(
  'lwf_employee',
  'LWF Employee',
  amount((a) => a.lwf_employee),
  {
    hidden: true,
  },
);
export const TOTAL_B = money(
  'total_contributions_b',
  'Total Contributions(B)',
  amount(contributionsB),
);
export const INCOME_TAX = money(
  'total_income_tax',
  'Total Income Tax',
  amount((a) => a.total_income_tax),
);
const ONE_TIME_DEDUCTIONS = money(
  'one_time_deductions',
  'One Time Deductions',
  amount((a) => a.one_time_deductions),
  { hidden: true },
);
const LOAN = money(
  'loan_recovery',
  'Loan Recovery',
  amount((a) => a.loan_recovery),
  {
    hidden: true,
  },
);
const ASSET = money(
  'asset_recovery',
  'Asset Recovery',
  amount((a) => a.asset_recovery),
  {
    hidden: true,
  },
);
export const TOTAL_C = money('total_deductions_c', 'Total Deductions(C)', amount(deductionsC));
const BONUS = money(
  'bonus',
  'Bonus',
  amount((a) => a.bonus),
);
const OVERTIME = money(
  'overtime',
  'Overtime',
  amount((a) => a.overtime),
);
export const CASH_ADVANCE = money('cash_advance_d', 'Cash Advance(D)', () => 0);
export const SETTLEMENT = money(
  'settlement_against_advance_e',
  'Settlement Against Advance(E)',
  () => 0,
);
export const REIMBURSEMENTS = money(
  'total_reimbursements_f',
  'Total Reimbursements(F)',
  amount((a) => a.total_reimbursements_f),
);
export const NET_PAY = money(
  'total_net_pay',
  'Total Net Pay',
  amount((a) => a.total_net_pay),
);
export const PF_EMPLOYER = money(
  'pf_employer',
  'PF - Employer',
  amount((a) => a.pf_employer),
);
const ESI_EMPLOYER = money(
  'esi_employer',
  'ESI - Employer',
  amount((a) => a.esi_employer),
  {
    hidden: true,
  },
);
const LWF_EMPLOYER = money(
  'lwf_employer',
  'LWF - Employer',
  amount((a) => a.lwf_employer),
  {
    hidden: true,
  },
);
const OUTSIDE_G = money(
  'total_outside_component_g',
  'Total Outside Component(G)',
  amount(outsideG),
);
const TOTAL_COST = money('total_cost', 'Total Cost', amount(totalCost));

/** Gross to net, as on the Keka pay register. */
export const GROSS_TO_NET = [
  COMPONENTS,
  OTHER_EARNINGS,
  ONE_TIME_PAYMENTS,
  ARREARS,
  GROSS,
  PF_EMPLOYEE,
  ESI_EMPLOYEE,
  PT,
  LWF_EMPLOYEE,
  TOTAL_B,
  INCOME_TAX,
  ONE_TIME_DEDUCTIONS,
  LOAN,
  ASSET,
  TOTAL_C,
  BONUS,
  OVERTIME,
  CASH_ADVANCE,
  SETTLEMENT,
  REIMBURSEMENTS,
  NET_PAY,
];
const ATTENDANCE = [PAYABLE_UNITS, LOP_DAYS, LOP_REVERSAL_DAYS, REMUNERATION];
const EMPLOYER_COST = [PF_EMPLOYER, ESI_EMPLOYER, LWF_EMPLOYER, OUTSIDE_G, TOTAL_COST];

// --- Status labels ----------------------------------------------------------------

const STATUS_LABELS: Record<string, string> = {
  FINALIZED: 'Executed',
  CALCULATED: 'Processed (not finalized)',
  SKIPPED: 'Skipped',
  ON_HOLD: 'On Hold',
  VOIDED: 'Voided',
  ERROR: 'Error',
  ROLLED_BACK: 'Rolled Back',
  STALE_SETTLEMENT: 'Settlement Changed',
};

export const payrollStatusLabel = (status: unknown) =>
  typeof status === 'string' && status
    ? (STATUS_LABELS[status.toUpperCase()] ??
      status.charAt(0).toUpperCase() + status.slice(1).toLowerCase().replace(/_/g, ' '))
    : 'Not Processed';

/** "salary_processing_on_hold" -> "Salary processing on hold"; messages are kept. */
export const humaniseReason = (reason: unknown): string | null => {
  if (typeof reason !== 'string' || !reason.trim()) return null;
  const value = reason.trim();
  if (!/^[a-z0-9_]+$/.test(value)) return value;
  const words = value.replace(/_/g, ' ');
  return words.charAt(0).toUpperCase() + words.slice(1);
};

const PAYROLL_STATUS = computedText('payroll_status', 'Payroll Status', (r) =>
  payrollStatusLabel(r.src.calc_status),
);
const STATUS_REASON = computedText('reason', 'Reason', (r) => humaniseReason(r.src.reason_raw));

// --- Comparison -----------------------------------------------------------------------

const formatAmount = (value: number) =>
  `${value > 0 ? '+' : ''}${value.toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;

/** Lines of both months by key, for the Details column. */
function lineChanges(a: RunAmounts, b: RunAmounts): { name: string; change: number }[] {
  const lines = new Map<string, { name: string; one: number; two: number }>();
  const add = (list: RunLine[], side: 'one' | 'two') => {
    for (const line of list) {
      const entry = lines.get(line.key) ?? { name: line.name, one: 0, two: 0 };
      entry[side] += line.amount;
      lines.set(line.key, entry);
    }
  };
  add(a.earningLines, 'one');
  add(b.earningLines, 'two');
  add(a.oneTimePaymentLines, 'one');
  add(b.oneTimePaymentLines, 'two');
  const changes = [...lines.values()].map((l) => ({ name: l.name, change: round2(l.two - l.one) }));
  if (round2(b.arrears - a.arrears))
    changes.push({ name: 'Arrears', change: round2(b.arrears - a.arrears) });
  return changes.filter((c) => c.change !== 0);
}

/** Why gross pay changed between month one and month two. */
export function compareReason(row: RunRowData): string | null {
  const { a, b, filters } = row;
  if (!a.calculations) return `Not processed in ${periodLabel(filters.one)}`;
  if (!b.calculations) return `Not processed in ${periodLabel(filters.two)}`;
  const reasons: string[] = [];
  if ((a.lop_days ?? 0) !== (b.lop_days ?? 0)) reasons.push('LOP days changed');
  else if ((a.payable_units ?? 0) !== (b.payable_units ?? 0)) reasons.push('Payable days changed');
  if (round2(b.arrears - a.arrears)) reasons.push('Arrears');
  if (round2(b.one_time_payments - a.one_time_payments)) reasons.push('One time payments');
  const salaryChanged = lineChanges(
    { ...a, oneTimePaymentLines: [], arrears: 0 },
    { ...b, oneTimePaymentLines: [], arrears: 0 },
  ).length;
  if (salaryChanged && !reasons.length) reasons.push('Salary components changed');
  return reasons.length ? reasons.join('; ') : null;
}

const percentChange = (row: RunRowData) =>
  row.a.calculations && row.b.calculations && row.a.gross_a
    ? round2(((row.b.gross_a - row.a.gross_a) / row.a.gross_a) * 100)
    : null;

// --- Summaries ------------------------------------------------------------------------

const code = (ctx: RunSummaryContext, line: { code?: string | null; name: string }) =>
  (line.code && ctx.accountingCodes.get(line.code)) ??
  ctx.accountingCodes.get(normaliseCode(line.name)) ??
  null;

interface SummaryLine {
  key: string;
  name: string;
  code: string | null;
  one: number;
  two: number;
}

function addLines(map: Map<string, SummaryLine>, lines: RunLine[], side: 'one' | 'two') {
  for (const line of lines) {
    const entry = map.get(line.key) ?? {
      key: line.key,
      name: line.name,
      code: line.code,
      one: 0,
      two: 0,
    };
    entry[side] += line.amount;
    map.set(line.key, entry);
  }
}

function addFixed(
  map: Map<string, SummaryLine>,
  key: string,
  name: string,
  one: number,
  two: number,
) {
  const entry = map.get(key) ?? { key, name, code: null, one: 0, two: 0 };
  entry.one += one;
  entry.two += two;
  map.set(key, entry);
}

const reconciliationRow = (ctx: RunSummaryContext, line: SummaryLine) => ({
  components: line.name,
  accounting_code: code(ctx, line),
  month_one: round2(line.one),
  month_two: round2(line.two),
  difference: round2(line.two - line.one),
});

/** Earnings by component for month one and two, then the Gross(A) total. */
function grossReconciliation(rows: RunRowData[], ctx: RunSummaryContext) {
  const lines = new Map<string, SummaryLine>();
  let grossOne = 0;
  let grossTwo = 0;
  for (const row of rows) {
    addLines(lines, row.a.earningLines, 'one');
    addLines(lines, row.b.earningLines, 'two');
    addLines(lines, row.a.oneTimePaymentLines, 'one');
    addLines(lines, row.b.oneTimePaymentLines, 'two');
    addFixed(lines, '__arrears', 'Arrears (LOP Reversal)', row.a.arrears, row.b.arrears);
    grossOne += row.a.gross_a;
    grossTwo += row.b.gross_a;
  }
  const order = new Map(ctx.components.map((c, i) => [c.key, i]));
  const sorted = [...lines.values()]
    .filter((l) => round2(l.one) || round2(l.two))
    .sort(
      (x, y) =>
        (order.get(x.key) ?? (x.key === '__arrears' ? 1e6 + 1 : 1e6)) -
          (order.get(y.key) ?? (y.key === '__arrears' ? 1e6 + 1 : 1e6)) ||
        x.name.localeCompare(y.name),
    );
  return [
    ...sorted.map((line) => reconciliationRow(ctx, line)),
    reconciliationRow(ctx, {
      key: '__gross',
      name: 'Gross(A)',
      code: null,
      one: grossOne,
      two: grossTwo,
    }),
  ];
}

/** Statutory contributions and deductions for month one and two (rows with an amount). */
function contributionReconciliation(rows: RunRowData[], ctx: RunSummaryContext) {
  const lines = new Map<string, SummaryLine>();
  const fixed: [string, string, (a: RunAmounts) => number][] = [
    ['PF_EMPLOYEE', 'PF Employee', (a) => a.pf_employee],
    ['PF_EMPLOYER', 'PF - Employer', (a) => a.pf_employer],
    ['ESI_EMPLOYEE', 'ESI Employee', (a) => a.esi_employee],
    ['ESI_EMPLOYER', 'ESI - Employer', (a) => a.esi_employer],
    ['PROFESSIONAL_TAX', 'Professional Tax', (a) => a.professional_tax],
    ['LWF_EMPLOYEE', 'LWF Employee', (a) => a.lwf_employee],
    ['LWF_EMPLOYER', 'LWF - Employer', (a) => a.lwf_employer],
    ['INCOME_TAX', 'Income Tax', (a) => a.total_income_tax],
  ];
  for (const row of rows) {
    for (const [key, name, pick] of fixed) addFixed(lines, key, name, pick(row.a), pick(row.b));
    addLines(lines, row.a.oneTimeDeductionLines, 'one');
    addLines(lines, row.b.oneTimeDeductionLines, 'two');
    addFixed(lines, 'LOAN_RECOVERY', 'Loan Recovery', row.a.loan_recovery, row.b.loan_recovery);
    addFixed(lines, 'ASSET_RECOVERY', 'Asset Recovery', row.a.asset_recovery, row.b.asset_recovery);
    addFixed(
      lines,
      'ATTENDANCE_PENALTY',
      'Attendance Penalty',
      row.a.attendance_penalty,
      row.b.attendance_penalty,
    );
  }
  return [...lines.values()]
    .filter((l) => round2(l.one) || round2(l.two))
    .map((line) => reconciliationRow(ctx, { ...line, code: line.code ?? line.key }));
}

/** Salary journal voucher of the month: section, component and amount. */
function journalVoucher(rows: RunRowData[], ctx: RunSummaryContext) {
  const totals = rows.reduce(
    (sum, row) => {
      for (const key of Object.keys(sum.fixed) as (keyof typeof sum.fixed)[])
        sum.fixed[key] += row.a[key];
      addLines(sum.earnings, row.a.earningLines, 'one');
      addLines(sum.earnings, row.a.oneTimePaymentLines, 'one');
      addLines(sum.deductions, row.a.oneTimeDeductionLines, 'one');
      sum.b += contributionsB(row.a);
      sum.c += deductionsC(row.a);
      return sum;
    },
    {
      fixed: {
        arrears: 0,
        gross_a: 0,
        pf_employee: 0,
        esi_employee: 0,
        professional_tax: 0,
        lwf_employee: 0,
        pf_employer: 0,
        esi_employer: 0,
        lwf_employer: 0,
        employer_contributions: 0,
        total_income_tax: 0,
        loan_recovery: 0,
        asset_recovery: 0,
        attendance_penalty: 0,
        bonus: 0,
        overtime: 0,
        total_reimbursements_f: 0,
        total_net_pay: 0,
      },
      earnings: new Map<string, SummaryLine>(),
      deductions: new Map<string, SummaryLine>(),
      b: 0,
      c: 0,
    },
  );
  const f = totals.fixed;
  const out: Record<string, unknown>[] = [];
  const push = (
    section: string,
    name: string,
    value: number,
    lineCode: string | null,
    total = false,
  ) => {
    if (!total && !round2(value)) return;
    out.push({
      section,
      component: name,
      accounting_code: total ? null : code(ctx, { code: lineCode, name }),
      amount: round2(value),
    });
  };
  const order = new Map(ctx.components.map((c, i) => [c.key, i]));
  for (const line of [...totals.earnings.values()].sort(
    (x, y) => (order.get(x.key) ?? 1e6) - (order.get(y.key) ?? 1e6) || x.name.localeCompare(y.name),
  ))
    push('Earnings', line.name, line.one, line.code);
  push('Earnings', 'Arrears (LOP Reversal)', f.arrears, null);
  push('Earnings', 'Gross(A)', f.gross_a, null, true);
  push('Contributions', 'PF Employee', f.pf_employee, 'PF_EMPLOYEE');
  push('Contributions', 'ESI Employee', f.esi_employee, 'ESI_EMPLOYEE');
  push('Contributions', 'Professional Tax', f.professional_tax, 'PROFESSIONAL_TAX');
  push('Contributions', 'LWF Employee', f.lwf_employee, 'LWF_EMPLOYEE');
  push('Contributions', 'Total Contributions(B)', totals.b, null, true);
  push('Employer Contributions', 'PF - Employer', f.pf_employer, 'PF_EMPLOYER');
  push('Employer Contributions', 'ESI - Employer', f.esi_employer, 'ESI_EMPLOYER');
  push('Employer Contributions', 'LWF - Employer', f.lwf_employer, 'LWF_EMPLOYER');
  push(
    'Employer Contributions',
    'Total Employer Contributions',
    f.employer_contributions,
    null,
    true,
  );
  push('Deductions', 'Income Tax', f.total_income_tax, 'INCOME_TAX');
  for (const line of totals.deductions.values()) push('Deductions', line.name, line.one, line.code);
  push('Deductions', 'Loan Recovery', f.loan_recovery, 'LOAN_RECOVERY');
  push('Deductions', 'Asset Recovery', f.asset_recovery, 'ASSET_RECOVERY');
  push('Deductions', 'Attendance Penalty', f.attendance_penalty, 'ATTENDANCE_PENALTY');
  push('Deductions', 'Total Deductions(C)', totals.c, null, true);
  push('Other Components', 'Bonus', f.bonus, 'BONUS');
  push('Other Components', 'Overtime', f.overtime, 'OVERTIME');
  push('Other Components', 'Total Reimbursements(F)', f.total_reimbursements_f, 'REIMBURSEMENT');
  push('Net Pay', 'Total Net Pay', f.total_net_pay, null, true);
  return out;
}

const inMonth = (day: string | null, p: RunPeriod) =>
  !!day && day >= firstDay(p) && day <= lastDay(p);

/** Keka's Employee Monthly Reconciliation lines for the month and the one before. */
function employeeReconciliation(rows: RunRowData[], ctx: RunSummaryContext) {
  const month = ctx.filters.period!;
  const prev = previous(month);
  const count = (test: (r: RunRowData, cur: boolean, before: boolean) => boolean) =>
    rows.filter((r) => test(r, r.src.in_month === true, r.src.in_prev === true)).length;
  const lines: [string, number][] = [
    [`Employees processed in ${periodLabel(prev)}`, count((_, __, before) => before)],
    [`Employees processed in ${periodLabel(month)}`, count((_, cur) => cur)],
    ['Employees joined and not excluded', count((r, cur) => cur && inMonth(r.joined, month))],
    [
      'Employees joined last month and processed for the first time this month',
      count((r, cur, before) => cur && !before && inMonth(r.joined, prev)),
    ],
    [
      'Employees excluded last month but not resigned this month and not excluded this month',
      count(
        (r, cur, before) =>
          cur && !before && !!r.joined && r.joined < firstDay(prev) && !inMonth(r.exited, month),
      ),
    ],
    [
      'Employees resigned last month but still a part of previous month and not in this month',
      count((r, cur, before) => before && !cur && inMonth(r.exited, prev)),
    ],
    [
      'Employees in last month and excluded this month',
      count(
        (r, cur, before) => before && !cur && !inMonth(r.exited, prev) && !inMonth(r.exited, month),
      ),
    ],
    [
      'Employees in last month and resigned this month',
      count((r, _, before) => before && inMonth(r.exited, month)),
    ],
    [
      'Employees in current month and joined after this month',
      count((r, cur) => cur && !!r.joined && r.joined > lastDay(month)),
    ],
  ];
  return lines.map(([description, value], i) => ({
    serial_number: i + 1,
    description: `${i + 1}. ${description}`,
    count: value,
  }));
}

// --- Filters ------------------------------------------------------------------------

export const ORG_FILTERS: PayrollRunFilterKey[] = [
  'employment_status',
  'job_title_ids',
  'cost_center_ids',
  'business_unit_ids',
  'department_ids',
  'location_ids',
  'search',
  'column_filters',
];
const ORG_NO_STATUS_FILTERS = ORG_FILTERS.filter((k) => k !== 'employment_status');
const MONTH: PayrollRunFilterKey[] = ['pay_group_ids', 'year', 'month'];
const COMPARE: PayrollRunFilterKey[] = [
  'pay_group_ids',
  'year_one',
  'month_one',
  'year_two',
  'month_two',
];
export const XLSX: ReportFormat[] = ['xlsx'];
const XLSX_PDF: ReportFormat[] = ['xlsx', 'pdf'];
export const BY_EMPLOYEE =
  'e.employee_number ASC NULLS LAST, e.employee_name ASC NULLS LAST, e.user_id';

// --- Definitions ----------------------------------------------------------------------

const T = PayrollRunReportType;

const definitions: PayrollRunReportDefinition[] = [
  {
    type: T.ANNUAL_COST,
    title: 'Annual Cost Report (Including components paid outside Gross)',
    description:
      'View annual cost report with salary components paid outside gross/paid separately (Expenses, Bonus, Cash Advance, Employer share).',
    filenameBase: 'annual-cost-report',
    output: 'view',
    filters: ['pay_group_ids', 'financial_year', ...ORG_FILTERS],
    requiredFilters: ['pay_group_ids', 'financial_year'],
    columns: [
      ...EMPLOYEE,
      DATE_OF_JOINING,
      PAY_GROUP,
      ...ORG,
      PAYROLL_TYPE,
      PAN,
      GENDER,
      DATE_OF_BIRTH,
      ...GROSS_TO_NET,
      ...EMPLOYER_COST,
    ],
    source: (ctx) =>
      employeeCalcs(ctx, ctx.filters.financial_year!.from, ctx.filters.financial_year!.to),
    orderBy: BY_EMPLOYEE,
    formats: XLSX,
  },
  {
    type: T.ARREAR,
    title: 'Monthly Arrear Report',
    description: "View arrear breakup report of employees' for any finalized payroll month.",
    filenameBase: 'monthly-arrear-report',
    output: 'view',
    filters: [...MONTH, ...ORG_FILTERS],
    requiredFilters: MONTH,
    columns: [
      ...EMPLOYEE,
      PAY_GROUP,
      ...ORG,
      PAN,
      PAYROLL_MONTH,
      PAYROLL_TYPE,
      LOP_REVERSAL_DAYS,
      computedText('arrear_details', 'Arrear Details', (r) => arrearDetails(r.src.calcs)),
      money(
        'arrears',
        'Arrear Gross(A)',
        amount((a) => a.arrears),
      ),
    ],
    source: (ctx) => monthCalcs(ctx, hasLine('k', 'LOP\\_REVERSAL\\_%')),
    orderBy: `${BY_EMPLOYEE}, src.payroll_type_label`,
    formats: XLSX,
  },
  {
    type: T.EMPLOYEE_COMPONENT_COMPARE,
    title: 'Employee Component Compare',
    description: 'Compare Payroll Components of each employee for any two months.',
    filenameBase: 'employee-component-compare',
    output: 'view',
    filters: [...COMPARE, ...ORG_FILTERS],
    requiredFilters: COMPARE,
    columns: [
      ...EMPLOYEE,
      EMPLOYMENT_STATUS,
      JOB_TITLE,
      DEPARTMENT,
      SUB_DEPARTMENT,
      LOCATION,
      BUSINESS_UNIT,
      COST_CENTER,
      money(
        'gross_pay_one',
        'Gross Pay (Month One)',
        (r) => (r.a.calculations ? r.a.gross_a : null),
        {
          labelFor: (f) => `Gross Pay-${periodLabel(f.one)}`,
        },
      ),
      number('payable_days_one', 'Payable Days (Month One)', (r) => r.a.payable_units, {
        labelFor: (f) => `Payable Days-${periodLabel(f.one)}`,
      }),
      number('lop_days_one', 'LOP Days (Month One)', (r) => r.a.lop_days, {
        labelFor: (f) => `LOP Days-${periodLabel(f.one)}`,
      }),
      money(
        'gross_pay_two',
        'Gross Pay (Month Two)',
        (r) => (r.b.calculations ? r.b.gross_a : null),
        {
          labelFor: (f) => `Gross Pay-${periodLabel(f.two)}`,
        },
      ),
      number('payable_days_two', 'Payable Days (Month Two)', (r) => r.b.payable_units, {
        labelFor: (f) => `Payable Days-${periodLabel(f.two)}`,
      }),
      number('lop_days_two', 'LOP Days (Month Two)', (r) => r.b.lop_days, {
        labelFor: (f) => `LOP Days-${periodLabel(f.two)}`,
      }),
      { key: 'change', label: '% Change', kind: 'percent', value: percentChange },
      computedText('reason', 'Reason', compareReason),
      computedText(
        'details',
        'Details',
        (r) =>
          lineChanges(r.a, r.b)
            .map((c) => `${c.name}: ${formatAmount(c.change)}`)
            .join('; ') || null,
      ),
    ],
    source: compareCalcs,
    orderBy: BY_EMPLOYEE,
    formats: XLSX,
  },
  {
    type: T.CONTRIBUTION_DEDUCTION_RECONCILIATION,
    title: 'Deductions and Contributions Reconciliation Report',
    description: 'Compare Deductions And Contributions Reconciliation Report for any two month',
    filenameBase: 'deductions-contributions-reconciliation',
    output: 'view',
    filters: [...COMPARE, ...ORG_NO_STATUS_FILTERS],
    requiredFilters: COMPARE,
    columns: RECONCILIATION_COLUMNS(),
    source: compareCalcs,
    orderBy: 'e.user_id',
    summarise: contributionReconciliation,
    formats: XLSX,
  },
  {
    type: T.COST_REPORT,
    title: 'Cost Report (Including components paid outside Gross)',
    description: 'Cost Report of employees for the selected month range.',
    filenameBase: 'cost-report',
    output: 'view',
    filters: ['pay_group_ids', 'from_year', 'from_month', 'to_year', 'to_month', ...ORG_FILTERS],
    requiredFilters: ['pay_group_ids', 'from_year', 'from_month', 'to_year', 'to_month'],
    columns: [
      ...EMPLOYEE,
      DATE_OF_JOINING,
      PAY_GROUP,
      ...ORG,
      PAYROLL_TYPE,
      PAN,
      GENDER,
      DATE_OF_BIRTH,
      ...GROSS_TO_NET,
      ...EMPLOYER_COST,
    ],
    source: (ctx) => employeeCalcs(ctx, ctx.filters.from!, ctx.filters.to!),
    orderBy: BY_EMPLOYEE,
    formats: XLSX,
    schedulable: false,
  },
  {
    type: T.EARNED_BONUS,
    title: 'Earned Bonus Report',
    description:
      'View the accrual and payout details of earned bonus for a selected bonus and bonus cycle.',
    filenameBase: 'earned-bonus-report',
    output: 'view',
    filters: ['pay_group_ids', 'bonus_type', 'bonus_cycle', ...ORG_FILTERS],
    requiredFilters: ['pay_group_ids', 'bonus_type', 'bonus_cycle'],
    columns: [
      ...EMPLOYEE,
      PAY_GROUP,
      ...ORG,
      sqlMoney('total_accrued_amount', 'Total Accrued Amount', 'src.total_accrued'),
      text(
        'payment_status',
        'Payment Status',
        "CASE WHEN src.all_paid THEN 'Paid' WHEN src.any_paid THEN 'Partially Paid' ELSE 'Pending' END",
      ),
      text('payout_month', 'Payout Month', "to_char(src.payout_date, 'Mon YYYY')"),
      sqlMoney('amount_paid', 'Amount Paid', 'src.amount_paid'),
      sqlMoney('remaining_amount', 'Remaining Amount', 'src.total_accrued - src.amount_paid'),
    ],
    source: ({ bind, filters, payGroupMatch }) => `SELECT b.user_id,
  COALESCE(b.payroll_pay_group_id::text, e.pay_group_id) AS pay_group_id,
  SUM(b.bonus_amount) AS total_accrued,
  SUM(CASE WHEN UPPER(b.payment_status) = 'PAID' THEN b.bonus_amount ELSE 0 END) AS amount_paid,
  BOOL_AND(UPPER(b.payment_status) = 'PAID') AS all_paid,
  BOOL_OR(UPPER(b.payment_status) = 'PAID') AS any_paid,
  MAX(COALESCE(b.paid_on, b.payout_due_on)) AS payout_date
FROM employee_bonus b
JOIN e ON e.user_id = b.user_id
WHERE b.company_id = $1::uuid AND b.deleted_at IS NULL AND b.status = 'active'
  AND UPPER(b.payment_status) NOT IN ('CANCELLED', 'REJECTED')
  AND LOWER(TRIM(b.bonus_type)) = LOWER(TRIM(${bind(filters.bonus_type)}))
  AND COALESCE(b.payout_due_on, b.paid_on, b.created_at::date)
    BETWEEN ${bind(filters.bonus_cycle!.from)}::date AND ${bind(filters.bonus_cycle!.to)}::date
GROUP BY b.user_id, COALESCE(b.payroll_pay_group_id::text, e.pay_group_id)
HAVING ${payGroupMatch('COALESCE(b.payroll_pay_group_id::text, e.pay_group_id)')}`,
    orderBy: BY_EMPLOYEE,
    formats: XLSX,
  },
  {
    type: T.EMPLOYEE_PAYROLL_STATUS,
    title: 'Employee Payroll Status',
    description: 'Payroll status for all employees',
    filenameBase: 'employee-payroll-status',
    output: 'view',
    filters: ['country', ...MONTH, 'search', 'column_filters'],
    requiredFilters: MONTH,
    columns: [
      ...EMPLOYEE,
      date('date_joined', 'Date Joined', 'e.date_of_joining'),
      WORKER_TYPE,
      PAY_GROUP,
      text(
        'month_name',
        'Month Name',
        `to_char(make_date(src.payroll_year, src.payroll_month, 1), 'Mon - YYYY')`,
      ),
      PAYROLL_STATUS,
      STATUS_REASON,
    ],
    source: (ctx) => {
      const p = ctx.filters.period!;
      return `SELECT s.user_id, s.pay_group_id, ${p.year} AS payroll_year, ${p.month} AS payroll_month,
  s.status AS calc_status, s.reason_raw
FROM (${ctx.statusCalcs([periodIndex(p)])}) s
WHERE ${ctx.payGroupMatch('s.pay_group_id')}`;
    },
    orderBy: BY_EMPLOYEE,
    formats: XLSX_PDF,
  },
  {
    type: T.EMPLOYEE_RECONCILIATION,
    title: 'Employee Monthly Reconciliation Report',
    description: "View employees' monthly reconciliation report for any finalized payroll month.",
    filenameBase: 'employee-monthly-reconciliation',
    output: 'view',
    filters: [
      ...MONTH,
      ...ORG_NO_STATUS_FILTERS.filter((k) => k !== 'search' && k !== 'column_filters'),
    ],
    requiredFilters: MONTH,
    columns: [
      { key: 'serial_number', label: 'S.No', kind: 'number' },
      { key: 'description', label: 'Description', kind: 'text' },
      { key: 'count', label: 'Count', kind: 'number' },
    ],
    source: (ctx) => `SELECT COALESCE(m.user_id, p.user_id) AS user_id,
  COALESCE(m.pay_group_id, p.pay_group_id) AS pay_group_id,
  (m.user_id IS NOT NULL) AS in_month,
  (p.user_id IS NOT NULL) AS in_prev
FROM (${processed(ctx, ctx.filters.period!)}) m
FULL JOIN (${processed(ctx, previous(ctx.filters.period!))}) p ON p.user_id = m.user_id`,
    orderBy: 'e.user_id',
    summarise: employeeReconciliation,
    formats: XLSX,
  },
  {
    type: T.GRATUITY,
    title: 'Gratuity Report',
    description:
      'View gratuity payable to eligible employees along with payment details in the selected month.',
    filenameBase: 'gratuity-report',
    output: 'download',
    filters: ['country', ...MONTH, ...ORG_FILTERS],
    requiredFilters: MONTH,
    columns: [
      ...EMPLOYEE,
      PAY_GROUP,
      LEGAL_ENTITY,
      COUNTRY,
      ...ORG,
      DATE_OF_JOINING,
      date('date_of_exit', 'Date of Exit', 'ex.exit_date'),
      text('selected_month', 'Selected Month', MONTH_LABEL_SQL),
      number('years_of_service', 'Years of Service', (r) =>
        yearsOfService(r.joined, r.exited, r.filters),
      ),
      sqlMoney('last_drawn_salary', 'Last Drawn Salary', 'src.last_drawn_salary'),
      money('gratuity_payable', 'Gratuity Payable', (r) => r.a.settlement.get('FNF_GRATUITY') ?? 0),
      text('payment_status', 'Payment Status', "CASE WHEN src.paid THEN 'Paid' ELSE 'Pending' END"),
      money('paid_amount', 'Paid Amount', (r) =>
        r.src.paid === true ? (r.a.settlement.get('FNF_GRATUITY') ?? 0) : 0,
      ),
      text('pay_out_month', 'Pay Out Month', MONTH_LABEL_SQL),
    ],
    source: (ctx) => `SELECT k.user_id, k.pay_group_id, k.payroll_year, k.payroll_month,
  jsonb_build_array(${CALC_JSON('k')}) AS calcs,
  ${PAID_SQL('k')} AS paid,
  ${LAST_DRAWN_SQL('k')} AS last_drawn_salary
FROM (${ctx.calcs([periodIndex(ctx.filters.period!)])}) k
WHERE k.payroll_type = 'FNF' AND ${hasLine('k', 'FNF\\_GRATUITY')}`,
    orderBy: BY_EMPLOYEE,
    formats: XLSX,
    schedulable: false,
  },
  {
    type: T.GROSS_COMPONENT_RECONCILIATION,
    title: 'Gross Component Reconciliation Report',
    description: 'Compare Gross Components Reconciliation for any two months',
    filenameBase: 'gross-component-reconciliation',
    output: 'view',
    filters: [...COMPARE, ...ORG_NO_STATUS_FILTERS],
    requiredFilters: COMPARE,
    columns: RECONCILIATION_COLUMNS(),
    source: compareCalcs,
    orderBy: 'e.user_id',
    summarise: grossReconciliation,
    formats: XLSX,
  },
  {
    type: T.GROUP_WISE_ACTUALS,
    title: 'Group Wise Actuals Summary',
    description: 'Department/designation/cost center wise monthly salary report.',
    filenameBase: 'group-wise-actuals-summary',
    output: 'view',
    filters: [...MONTH, 'search', 'column_filters'],
    requiredFilters: MONTH,
    columns: [
      ...EMPLOYEE,
      DATE_OF_JOINING,
      WORKER_TYPE,
      DEPARTMENT,
      SUB_DEPARTMENT,
      LOCATION,
      COST_CENTER,
      GENDER,
      DATE_OF_BIRTH,
      PAN,
      text('time_type', 'Time Type', 'ex.time_type'),
      DESIGNATION,
      text('state', 'State', 'ex.state'),
      text('bank', 'Bank', 'fin.bank_name'),
      text('bank_account_no', 'Bank Account No', 'fin.account_number'),
      text('ifsc_code', 'IFSC Code', 'fin.ifsc_code'),
      text('payment_mode', 'Payment Mode', 'fin.payment_mode'),
      text('esi_number', 'ESI Number', 'fin.esi_number'),
      text('pf_number', 'PF Number', 'fin.pf_number'),
      text('pf_uan_number', 'PF UAN Number', 'fin.uan'),
      COMPONENTS,
      OTHER_EARNINGS,
      ONE_TIME_PAYMENTS,
      ARREARS,
      GROSS,
      PF_EMPLOYEE,
      PF_EMPLOYER,
      TOTAL_B,
      INCOME_TAX,
      TOTAL_C,
      BONUS,
      OVERTIME,
      CASH_ADVANCE,
      SETTLEMENT,
      REIMBURSEMENTS,
      NET_PAY,
      TOTAL_COST,
    ],
    source: (ctx) => monthCalcs(ctx),
    financial: true,
    orderBy: `${BY_EMPLOYEE}, src.payroll_type_label`,
    formats: XLSX,
  },
  {
    type: T.HEAD_COUNT,
    title: 'Head Count Monthly Report',
    description:
      'View head count data for any finalized payroll month (Total count/New Joinees/New exits).',
    filenameBase: 'head-count-monthly-report',
    output: 'view',
    filters: [...MONTH, ...ORG_NO_STATUS_FILTERS],
    requiredFilters: MONTH,
    columns: [
      ...EMPLOYEE,
      ...ORG_NO_STATUS,
      DATE_OF_JOINING,
      date('exit_date', 'Exit Date', 'ex.exit_date'),
      text('status', 'Status', 'src.head_count_status'),
    ],
    source: (ctx) => `SELECT COALESCE(m.user_id, p.user_id) AS user_id,
  COALESCE(m.pay_group_id, p.pay_group_id) AS pay_group_id,
  CASE WHEN m.user_id IS NULL THEN 'New Exclusion'
       WHEN p.user_id IS NULL THEN 'New Inclusion' ELSE 'Existing' END AS head_count_status
FROM (${processed(ctx, ctx.filters.period!)}) m
FULL JOIN (${processed(ctx, previous(ctx.filters.period!))}) p ON p.user_id = m.user_id`,
    countBy: 'src.head_count_status',
    orderBy: BY_EMPLOYEE,
    formats: XLSX,
  },
  {
    type: T.LEAVE_ENCASHMENT,
    title: 'Leave Encashment Report',
    description:
      'View leave encashed and amount paid for different leave types in the selected date range.',
    filenameBase: 'leave-encashment-report',
    output: 'download',
    filters: ['country', 'pay_group_ids', 'date_range', ...ORG_FILTERS],
    requiredFilters: ['pay_group_ids', 'date_range'],
    columns: [
      ...EMPLOYEE,
      PAY_GROUP,
      LEGAL_ENTITY,
      COUNTRY,
      ...ORG,
      computedText('leave_type', 'Leave Type', (r) => encashmentRecords(r.src.calcs).types, {
        fallback: NOT_AVAILABLE,
      }),
      number('no_of_days', 'No.of days', (r) => encashmentRecords(r.src.calcs).days),
      text('leave_encashment_policy', 'Leave Encashment Policy', 'NULL::text', {
        fallback: NOT_AVAILABLE,
      }),
      money('amount', 'Amount', (r) => r.a.settlement.get('FNF_LEAVE_ENCASHMENT') ?? 0),
      text('pay_out_month', 'Pay Out Month', MONTH_LABEL_SQL),
    ],
    source: (ctx) => `SELECT k.user_id, k.pay_group_id, k.payroll_year, k.payroll_month,
  jsonb_build_array(${CALC_JSON('k')}) AS calcs
FROM (${ctx.calcs(
      rangeOf(ctx.filters.date_from!, ctx.filters.date_to!),
      `c.run_end_date BETWEEN ${ctx.bind(ctx.filters.date_from)}::date AND ${ctx.bind(ctx.filters.date_to)}::date`,
    )}) k
WHERE k.payroll_type = 'FNF' AND ${hasLine('k', 'FNF\\_LEAVE\\_ENCASHMENT')}`,
    orderBy: `${BY_EMPLOYEE}, src.payroll_year, src.payroll_month`,
    formats: XLSX,
    schedulable: false,
  },
  {
    type: T.MONTHLY_BATCH_PAYMENT,
    title: 'Monthly Batch Payment Transfer Report',
    description: 'Payment Transfer Report - Bank Transfer, Cheque, Cash',
    filenameBase: 'monthly-batch-payment',
    output: 'view',
    filters: [...MONTH, ...ORG_FILTERS],
    requiredFilters: MONTH,
    columns: [
      text('batch_name', 'Batch', 'src.batch_name'),
      text('batch_status', 'Batch Status', 'src.batch_status'),
      ...EMPLOYEE,
      JOB_TITLE,
      LOCATION,
      text(
        'month_name',
        'Month Name',
        `to_char(make_date(src.payroll_year, src.payroll_month, 1), 'Mon YYYY')`,
      ),
      text(
        'payment_mode',
        'Payment Mode',
        "COALESCE(INITCAP(REPLACE(NULLIF(TRIM(src.batch_payment_mode), ''), '_', ' ')), fin.payment_mode)",
      ),
      text(
        'bank_details',
        'Bank Details',
        `NULLIF(CONCAT_WS(' · ', COALESCE(src.batch_bank_name, fin.bank_name),
          COALESCE(src.batch_account_number, fin.account_number),
          COALESCE(src.batch_ifsc_code, fin.ifsc_code)), '')`,
        { fallback: 'N/A' },
      ),
      sqlMoney('salary', 'Salary', 'COALESCE(src.batch_amount, src.net_pay)'),
      { ...DEPARTMENT, hidden: true },
      { ...SUB_DEPARTMENT, hidden: true },
      { ...COST_CENTER, hidden: true },
      { ...EMPLOYMENT_STATUS, hidden: true },
    ],
    source: (ctx) => `SELECT k.user_id, k.pay_group_id, k.payroll_year, k.payroll_month, k.net_pay,
  COALESCE(bb.batch_name, 'Non Batched Employees') AS batch_name,
  CASE WHEN bb.batch_name IS NULL THEN 'Batch Not Created'
       WHEN UPPER(bb.batch_status) = 'PAID' THEN 'Paid' ELSE 'Not Paid' END AS batch_status,
  COALESCE(bb.employee_payment_mode, bb.batch_payment_mode) AS batch_payment_mode,
  bb.bank_name AS batch_bank_name, bb.account_number AS batch_account_number,
  bb.ifsc_code AS batch_ifsc_code, bb.amount AS batch_amount
FROM (${ctx.calcs([periodIndex(ctx.filters.period!)])}) k
LEFT JOIN LATERAL (
  SELECT b.batch_name, b.status AS batch_status, b.payment_mode AS batch_payment_mode,
    be.payment_mode AS employee_payment_mode, be.bank_name, be.account_number, be.ifsc_code, be.amount
  FROM payroll_payment_batch_employees be
  JOIN payroll_payment_batches b ON b.payroll_payment_batch_id = be.payroll_payment_batch_id
  WHERE be.company_id = $1::uuid AND be.deleted_at IS NULL AND be.employee_id = k.user_id
    AND b.deleted_at IS NULL AND b.pay_group_id::text = k.pay_group_id
    AND b.run_start_date = k.run_start_date AND b.run_end_date = k.run_end_date
    AND (be.payroll_employee_calculation_id IS NULL OR be.payroll_employee_calculation_id::text = k.calc_id)
  ORDER BY b.created_at DESC
  LIMIT 1
) bb ON TRUE`,
    financial: true,
    orderBy: `src.batch_name, ${BY_EMPLOYEE}`,
    formats: XLSX,
    schedulable: false,
  },
  {
    type: T.PAY_REGISTER,
    title: 'Monthly Component Break Up (Pay Register)',
    description: 'Component Break Up for given Month.',
    filenameBase: 'monthly-component-break-up',
    output: 'view',
    filters: ['country', ...MONTH, ...ORG_FILTERS],
    requiredFilters: MONTH,
    columns: [
      ...EMPLOYEE,
      DATE_OF_JOINING,
      PAY_GROUP,
      ...ORG,
      GENDER,
      DATE_OF_BIRTH,
      PAYROLL_MONTH,
      PAYROLL_TYPE,
      PAN,
      ...ATTENDANCE,
      ...GROSS_TO_NET,
    ],
    source: (ctx) => monthCalcs(ctx),
    orderBy: `${BY_EMPLOYEE}, src.payroll_type_label`,
    formats: XLSX,
  },
  {
    type: T.PAY_REGISTER_FINANCIAL,
    title: 'Monthly Component Break Up And Financial Details (Pay Register)',
    description: 'Component break up for given month with financial details.',
    filenameBase: 'monthly-component-break-up-financial-details',
    output: 'view',
    filters: ['country', ...MONTH, ...ORG_FILTERS],
    requiredFilters: MONTH,
    columns: [
      ...EMPLOYEE,
      DATE_OF_JOINING,
      PAY_GROUP,
      ...ORG,
      GENDER,
      DATE_OF_BIRTH,
      PAN,
      text('uan', 'UAN', 'fin.uan'),
      PAYROLL_MONTH,
      PAYROLL_TYPE,
      text('payment_mode', 'Payment Mode', 'fin.payment_mode'),
      text('bank_name', 'Bank Name', 'fin.bank_name'),
      text('account_number', 'Account Number', 'fin.account_number'),
      text('ifsc_code', 'IFSC code', 'fin.ifsc_code'),
      ...ATTENDANCE,
      ...GROSS_TO_NET,
    ],
    source: (ctx) => monthCalcs(ctx),
    financial: true,
    orderBy: `${BY_EMPLOYEE}, src.payroll_type_label`,
    formats: XLSX,
    schedulable: false,
  },
  {
    type: T.MONTHLY_COST,
    title: 'Monthly Cost Report (Including components paid outside Gross)',
    description:
      'View monthly cost report with salary components paid outside gross/paid separately (Expenses, Bonus, Cash Advance, Employer share).',
    filenameBase: 'monthly-cost-report',
    output: 'view',
    filters: [...MONTH, ...ORG_FILTERS],
    requiredFilters: MONTH,
    columns: [
      ...EMPLOYEE,
      DATE_OF_JOINING,
      PAY_GROUP,
      ...ORG,
      DESIGNATION,
      PAYROLL_MONTH,
      PAYROLL_TYPE,
      PAN,
      GENDER,
      DATE_OF_BIRTH,
      ...ATTENDANCE,
      ...GROSS_TO_NET,
      ...EMPLOYER_COST,
    ],
    source: (ctx) => monthCalcs(ctx),
    orderBy: `${BY_EMPLOYEE}, src.payroll_type_label`,
    formats: XLSX,
  },
  {
    type: T.ONE_TIME_DEDUCTIONS,
    title: 'Monthly One Time Deduction Report',
    description: 'View monthly one time deduction report with deduction name, amount and comment.',
    filenameBase: 'one-time-deductions-report',
    output: 'view',
    filters: [...MONTH, ...ORG_FILTERS],
    requiredFilters: MONTH,
    columns: [
      ...EMPLOYEE,
      PAY_GROUP,
      ...ORG,
      PAN,
      text('deduction_name', 'Deduction Name', 'src.line_name'),
      PAYROLL_TYPE,
      sqlMoney('amount', 'Amount', 'src.line_amount'),
      text('comment', 'Comment', 'src.comment'),
    ],
    source: (ctx) => oneTimeLines(ctx, 'ADHOC_DEDUCTION_'),
    orderBy: `${BY_EMPLOYEE}, src.line_name`,
    formats: XLSX,
  },
  {
    type: T.ONE_TIME_PAYMENTS,
    title: 'One Time Payment Report',
    description: 'View monthly one time payment report with payment name, amount and comment.',
    filenameBase: 'one-time-payments-report',
    output: 'view',
    filters: [...MONTH, ...ORG_FILTERS],
    requiredFilters: MONTH,
    columns: [
      ...EMPLOYEE,
      PAY_GROUP,
      ...ORG,
      PAN,
      text('payment_name', 'Payment Name', 'src.line_name'),
      PAYROLL_TYPE,
      sqlMoney('amount', 'Amount', 'src.line_amount'),
      text('comment', 'Comment', 'src.comment'),
    ],
    source: (ctx) => oneTimeLines(ctx, 'ADHOC_PAYMENT_'),
    orderBy: `${BY_EMPLOYEE}, src.line_name`,
    formats: XLSX,
  },
  {
    type: T.OVERTIME_PAYMENTS,
    title: 'Overtime Payment Report',
    description: 'View overtime payments report with shift, paycode and payment details.',
    filenameBase: 'overtime-payments-report',
    output: 'view',
    filters: [...MONTH, ...ORG_FILTERS],
    requiredFilters: MONTH,
    columns: [
      ...EMPLOYEE,
      DEPARTMENT,
      SUB_DEPARTMENT,
      LOCATION,
      BUSINESS_UNIT,
      COST_CENTER,
      text('overtime_month', 'Overtime Month', MONTH_LABEL_SQL),
      PAYROLL_TYPE,
      number('overtime_hours', 'Overtime Hours', (r) => r.a.overtime_hours),
      money('calculated_amount', 'Calculated Amount', (r) => r.a.calculated_overtime),
      sqlMoney('adjusted_amount', 'Adjusted Amount', 'src.adjusted_amount'),
      money(
        'total_amount',
        'Total Amount',
        amount((a) => a.overtime),
      ),
      text(
        'details',
        'Details',
        "NULLIF(CONCAT_WS(' · ', INITCAP(REPLACE(NULLIF(TRIM(src.pay_action), ''), '_', ' ')), NULLIF(TRIM(src.adjustment_comment), '')), '')",
      ),
    ],
    source: (ctx) => `SELECT k.user_id, k.pay_group_id, k.payroll_year, k.payroll_month,
  ${TYPE_LABEL('k')} AS payroll_type_label,
  jsonb_build_array(${CALC_JSON('k')}) AS calcs,
  adj.amount AS adjusted_amount, adj.comment AS adjustment_comment, adj.pay_action
FROM (${ctx.calcs([periodIndex(ctx.filters.period!)])}) k
LEFT JOIN LATERAL (
  SELECT pri.amount, pri.comment, pri.pay_action
  FROM payroll_run_input pri
  WHERE pri.organization_id = $1::uuid AND pri.employee_id = k.user_id
    AND pri.pay_group_id::text = k.pay_group_id AND pri.section = 'OVERTIME_ADJUSTMENT'
    AND pri.status = 'ACTIVE' AND pri.deleted_at IS NULL
    AND pri.run_start_date = k.run_start_date AND pri.run_end_date = k.run_end_date
  ORDER BY pri.updated_at DESC
  LIMIT 1
) adj ON TRUE
WHERE adj.amount IS NOT NULL
  OR ${jsonNumber("k.calculation_json -> 'overtime_earning'")} > 0
  OR ${jsonNumber("k.calculation_json #> '{attendance,overtime_amount}'")} > 0`,
    orderBy: `${BY_EMPLOYEE}, src.payroll_type_label`,
    formats: XLSX,
  },
  {
    type: T.JOURNAL_VOUCHER,
    title: 'Salary Journal Voucher Report',
    description: 'View salary Journal Voucher report for any finalized payroll month.',
    filenameBase: 'salary-journal-voucher',
    output: 'view',
    filters: [
      ...MONTH,
      ...ORG_NO_STATUS_FILTERS.filter((k) => k !== 'search' && k !== 'column_filters'),
    ],
    requiredFilters: MONTH,
    columns: [
      { key: 'section', label: 'Section', kind: 'text' },
      { key: 'component', label: 'Component', kind: 'text' },
      { key: 'accounting_code', label: 'Accounting Code', kind: 'text' },
      { key: 'amount', label: 'Amount', kind: 'money' },
    ],
    source: (ctx) => `SELECT k.user_id, MAX(k.pay_group_id) AS pay_group_id,
  jsonb_agg(${CALC_JSON('k')}) AS calcs
FROM (${ctx.calcs([periodIndex(ctx.filters.period!)])}) k
GROUP BY k.user_id`,
    orderBy: 'e.user_id',
    summarise: journalVoucher,
    formats: XLSX,
  },
  {
    type: T.EXITS_PAYROLL_STATUS,
    title: 'Exits Payroll Status',
    description: 'Exit Payroll status for the selected month',
    filenameBase: 'exits-payroll-status',
    output: 'view',
    filters: [...MONTH, ...ORG_NO_STATUS_FILTERS],
    requiredFilters: MONTH,
    columns: [
      ...EMPLOYEE,
      date('exit_date', 'Exit Date', 'ex.exit_date'),
      WORKER_TYPE,
      ...ORG_NO_STATUS,
      PAYROLL_STATUS,
      STATUS_REASON,
    ],
    source: (ctx) =>
      statusOf(
        ctx,
        `ex.exit_date BETWEEN ${ctx.bind(firstDay(ctx.filters.period!))}::date AND ${ctx.bind(lastDay(ctx.filters.period!))}::date`,
      ),
    orderBy: BY_EMPLOYEE,
    formats: XLSX_PDF,
  },
  {
    type: T.NEW_JOINEES_PAYROLL_STATUS,
    title: 'New Joinee Payroll Status',
    description: 'New Joiner Payroll status for the selected month',
    filenameBase: 'new-joinee-payroll-status',
    output: 'view',
    filters: [...MONTH, ...ORG_NO_STATUS_FILTERS],
    requiredFilters: MONTH,
    columns: [
      ...EMPLOYEE,
      DATE_OF_JOINING,
      WORKER_TYPE,
      ...ORG_NO_STATUS,
      PAYROLL_STATUS,
      STATUS_REASON,
    ],
    source: (ctx) =>
      statusOf(
        ctx,
        `e.date_of_joining BETWEEN ${ctx.bind(firstDay(ctx.filters.period!))}::date AND ${ctx.bind(lastDay(ctx.filters.period!))}::date`,
      ),
    orderBy: BY_EMPLOYEE,
    formats: XLSX_PDF,
  },
  {
    type: T.SHIFT_ALLOWANCE_PAYMENTS,
    title: 'Shift Allowance Payment Report',
    description: 'View monthly shift allowance payment report with shift date and start,end time.',
    filenameBase: 'shift-allowance-payments-report',
    output: 'view',
    filters: [...MONTH, ...ORG_FILTERS],
    requiredFilters: MONTH,
    columns: [
      ...EMPLOYEE,
      PAY_GROUP,
      ...ORG,
      text('shift_allowance_month', 'Shift Allowance Month', MONTH_LABEL_SQL),
      PAYROLL_TYPE,
      sqlMoney('calculated_amount', 'Calculated Amount', '0'),
      sqlMoney('adjusted_amount', 'Adjusted Amount', 'src.adjusted_amount'),
      sqlMoney('total_amount', 'Total Amount', 'COALESCE(src.adjusted_amount, 0)'),
      text(
        'details',
        'Details',
        "NULLIF(CONCAT_WS(' · ', INITCAP(REPLACE(NULLIF(TRIM(src.pay_action), ''), '_', ' ')), NULLIF(TRIM(src.comment), '')), '')",
      ),
    ],
    source: ({ bind, filters, payGroupMatch }) => {
      const p = filters.period!;
      return `SELECT pri.employee_id AS user_id, pri.pay_group_id::text AS pay_group_id,
  ${p.year} AS payroll_year, ${p.month} AS payroll_month,
  CASE WHEN r.run_type = 'OFF_CYCLE' THEN 'Off Cycle' ELSE 'Regular' END AS payroll_type_label,
  pri.amount AS adjusted_amount, pri.comment, pri.pay_action
FROM payroll_run_input pri
LEFT JOIN payroll_run r ON r.payroll_run_id::text = pri.payroll_run_id AND r.deleted_at IS NULL
WHERE pri.organization_id = $1::uuid AND pri.section = 'SHIFT_ALLOWANCE_ADJUSTMENT'
  AND pri.status = 'ACTIVE' AND pri.deleted_at IS NULL AND pri.employee_id IS NOT NULL
  AND pri.run_start_date BETWEEN ${bind(firstDay(p))}::date AND ${bind(lastDay(p))}::date
  AND ${payGroupMatch('pri.pay_group_id::text')}
  AND EXISTS (
    SELECT 1 FROM payroll_employee_calculations c
    WHERE c.organization_id = $1::uuid AND c.employee_id = pri.employee_id
      AND c.pay_group_id = pri.pay_group_id AND c.run_start_date = pri.run_start_date
      AND c.status = 'FINALIZED' AND c.deleted_at IS NULL)`;
    },
    orderBy: BY_EMPLOYEE,
    formats: XLSX,
  },
];

function RECONCILIATION_COLUMNS(): RunColumn[] {
  return [
    { key: 'components', label: 'Components', kind: 'text' },
    { key: 'accounting_code', label: 'Accounting Code', kind: 'text' },
    { key: 'month_one', label: 'Month One', kind: 'money', labelFor: (f) => periodLabel(f.one) },
    { key: 'month_two', label: 'Month Two', kind: 'money', labelFor: (f) => periodLabel(f.two) },
    { key: 'difference', label: 'Difference', kind: 'money', hidden: true },
  ];
}

/** One-time payment or deduction lines of the month's finalized payroll, with the input's comment. */
function oneTimeLines(ctx: RunSourceContext, prefix: 'ADHOC_PAYMENT_' | 'ADHOC_DEDUCTION_') {
  return `SELECT k.user_id, k.pay_group_id, k.payroll_year, k.payroll_month,
  ${TYPE_LABEL('k')} AS payroll_type_label,
  COALESCE(NULLIF(TRIM(line ->> 'component_name'), ''), NULLIF(TRIM(pri.input_type), '')) AS line_name,
  CASE WHEN jsonb_typeof(line -> 'prorated_amount') = 'number' THEN (line ->> 'prorated_amount')::numeric
       WHEN jsonb_typeof(line -> 'amount') = 'number' THEN (line ->> 'amount')::numeric ELSE 0 END AS line_amount,
  NULLIF(TRIM(pri.comment), '') AS comment
FROM (${ctx.calcs([periodIndex(ctx.filters.period!)])}) k
CROSS JOIN LATERAL ${LINES('k')} line
LEFT JOIN payroll_run_input pri ON pri.organization_id = $1::uuid
  AND pri.payroll_run_input_id::text = SUBSTRING(line ->> 'component_code' FROM ${prefix.length + 1})
WHERE line ->> 'component_code' LIKE '${prefix.replace(/_/g, '\\_')}%'`;
}

/** Whether the employee's line of this calculation is in a payment batch marked paid. */
const PAID_SQL = (k: string) => `EXISTS (
  SELECT 1 FROM payroll_payment_batch_employees be
  JOIN payroll_payment_batches b ON b.payroll_payment_batch_id = be.payroll_payment_batch_id
  WHERE be.company_id = $1::uuid AND be.deleted_at IS NULL AND b.deleted_at IS NULL
    AND be.employee_id = ${k}.user_id AND UPPER(b.status) = 'PAID'
    AND b.run_start_date = ${k}.run_start_date AND b.run_end_date = ${k}.run_end_date
    AND (be.payroll_employee_calculation_id IS NULL OR be.payroll_employee_calculation_id::text = ${k}.calc_id))`;

/** Gross of the last finalized regular payroll up to the month. */
const LAST_DRAWN_SQL = (k: string) => `(
  SELECT c2.gross_earnings FROM payroll_employee_calculations c2
  WHERE c2.organization_id = $1::uuid AND c2.employee_id = ${k}.user_id AND c2.deleted_at IS NULL
    AND c2.status = 'FINALIZED' AND c2.payroll_type <> 'FNF'
    AND c2.payroll_year * 12 + c2.payroll_month - 1 <= ${k}.period
  ORDER BY c2.payroll_year DESC, c2.payroll_month DESC, c2.created_at DESC
  LIMIT 1)`;

/** Payroll months touching a date range. */
function rangeOf(from: string, to: string) {
  const [fy, fm] = from.split('-').map(Number);
  const [ty, tm] = to.split('-').map(Number);
  return { from: fy * 12 + fm - 1, to: ty * 12 + tm - 1 };
}

/** "LOP Reversal (Mar 2026): 1,200; ..." from the arrear lines of the calculations. */
function arrearDetails(calcs: unknown): string | null {
  const parts: string[] = [];
  for (const calc of Array.isArray(calcs) ? calcs : []) {
    const lines = (calc as { component_breakup?: unknown })?.component_breakup;
    for (const line of Array.isArray(lines) ? lines : []) {
      const item = line as Record<string, unknown>;
      if (typeof item.component_code !== 'string' || !/^LOP_REVERSAL_/i.test(item.component_code))
        continue;
      const value = Number(item.prorated_amount ?? item.amount ?? 0) || 0;
      const name = typeof item.component_name === 'string' ? item.component_name : 'Arrear';
      parts.push(`${name}: ${value.toLocaleString('en-IN', { maximumFractionDigits: 2 })}`);
    }
  }
  return parts.length ? parts.join('; ') : null;
}

/** Leave types and days of the F&F leave encashment records, when HRMS recorded them. */
export function encashmentRecords(calcs: unknown): { types: string | null; days: number | null } {
  const types = new Set<string>();
  let days: number | null = null;
  for (const calc of Array.isArray(calcs) ? calcs : []) {
    const records = ((calc as { calculation_json?: { input?: { fnf?: { records?: unknown } } } })
      ?.calculation_json?.input?.fnf?.records ?? []) as unknown[];
    for (const record of Array.isArray(records) ? records : []) {
      const r = (record ?? {}) as Record<string, unknown>;
      if (r.leave_encashment_amount === undefined && r.encashment_amount === undefined) continue;
      const type = [r.leave_type_name, r.leave_type, r.leave_name].find(
        (v): v is string => typeof v === 'string' && !!v.trim(),
      );
      if (type) types.add(type.trim());
      const d = [r.encashment_days, r.encashed_days, r.leave_days, r.days]
        .map((v) => Number(v))
        .find((v) => Number.isFinite(v));
      if (d !== undefined) days = (days ?? 0) + d;
    }
  }
  return { types: types.size ? [...types].join(', ') : null, days };
}

/** Years between joining and exit (or the month end), to two decimals. */
function yearsOfService(joined: string | null, exited: string | null, filters: ParsedRunFilters) {
  if (!joined) return null;
  const end = exited ?? (filters.period ? lastDay(filters.period) : null);
  if (!end) return null;
  const days = (Date.parse(end) - Date.parse(joined)) / 86_400_000;
  return Number.isFinite(days) && days >= 0 ? days / 365.25 : null;
}

export const PAYROLL_RUN_REPORT_DEFINITIONS: ReadonlyMap<string, PayrollRunReportDefinition> =
  new Map(definitions.map((definition) => [definition.type, definition]));

const MONTH_ORG = [...MONTH, ...ORG_FILTERS];

/** Payroll run reports HRMS has no data for yet: listed, but cannot run. */
export const UNAVAILABLE_PAYROLL_RUN_REPORTS: ReadonlyMap<string, UnavailablePayrollRunReport> =
  new Map(
    (
      [
        {
          type: T.AIR_TICKET_ADVANCE_ACCRUAL,
          title: 'Air Ticket Advance Accrual Report',
          description:
            'View air ticket advance accrual reports for eligible employees in a selected month.',
          reason:
            'HRMS has no air ticket policies, eligibility or accruals (the employee profile only has an empty air_ticket_policy field).',
          filters: [...MONTH_ORG],
          requiredFilters: [...MONTH],
          columns: [],
          formats: XLSX,
        },
        {
          type: T.GRATUITY_EXCLUDING_LOP,
          title: 'Gratuity Excluding LOP Report',
          description:
            'View gratuity payable to eligible employees (excluding lop) along with payment details in the selected month.',
          reason:
            'HRMS computes gratuity only in the full and final settlement, on full service; it has no gratuity figure that excludes LOP days.',
          filters: [...MONTH_ORG],
          requiredFilters: [...MONTH],
          columns: [
            'Employee Number',
            'Employee Name',
            'Pay Group',
            'Legal Entity',
            'Country',
            'Date of Joining',
            'Date of Exit',
            'Selected Month',
            'Years of Service',
            'Last Drawn Salary',
            'Gratuity Payable',
            'Payment Status',
            'Paid Amount',
            'Pay Out Month',
          ],
          formats: XLSX,
        },
        {
          type: T.GRATUITY_MONTHLY_ACCRUAL,
          title: 'Gratuity Monthly Accrual Liability Report',
          description:
            'View gratuity payable to eligible employees liable by the employer for the particular selected month.',
          reason:
            'HRMS does not accrue gratuity monthly; gratuity is only calculated when an employee exits (full and final settlement).',
          filters: [...MONTH_ORG],
          requiredFilters: [...MONTH],
          columns: [
            'Employee Number',
            'Employee Name',
            'Days in Selected Month (A)',
            'Loss of Pay Days in selected Month (B)',
            'Payable (Actual) Days in selected month (A-B)',
            'Gratuity Accrued in Selected Month',
            'Total years in service (C)',
            'Total LOP Days (D)',
            'Actual Years of Service (C-D)',
            'Total Gratuity Accrued till Selected Month',
            'Payable Gratuity',
          ],
          formats: XLSX,
        },
      ] satisfies UnavailablePayrollRunReport[]
    ).map((report) => [report.type, report]),
  );

export function getPayrollRunReportDefinition(
  type: PayrollRunReportType,
): PayrollRunReportDefinition {
  const definition = PAYROLL_RUN_REPORT_DEFINITIONS.get(type);
  if (!definition) throw new NotFoundException(`Unknown payroll run report "${type}".`);
  return definition;
}

/** Standard (non component) columns of a definition, in order. */
export const runStaticColumns = (definition: PayrollRunReportDefinition): RunStaticColumn[] =>
  definition.columns.filter(
    (column): column is RunStaticColumn => !isComponentSlot(column) && !isMonthSlot(column),
  );

/**
 * Reports that need the company's salary components: the ones with component
 * columns, and those that group or describe earnings by component.
 */
export const isComponentReport = (definition: PayrollRunReportDefinition) =>
  definition.columns.some(isComponentSlot) ||
  definition.type === PayrollRunReportType.GROSS_COMPONENT_RECONCILIATION ||
  definition.type === PayrollRunReportType.JOURNAL_VOUCHER ||
  definition.type === PayrollRunReportType.EMPLOYEE_COMPONENT_COMPARE;
