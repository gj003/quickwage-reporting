/**
 * Payroll > Reports > Loan Reports, on the payroll run report engine.
 *
 * HRMS keeps loans as a ledger (`loan`): WITHDRAWAL rows are the salary
 * advances paid to an employee (the loans), REPAYMENT rows what was paid back
 * (the same outstanding balance HRMS's full and final settlement recovers).
 * Repayments are applied to the employee's withdrawals oldest first. The
 * ledger has no request approvals, categories, interest or EMI schedule:
 * every loan is a Salary Advance, disbursed when withdrawn, interest free.
 * EMIs are the loan recoveries deducted in finalized payslips
 * (calculation_json.loan_recovery).
 */
import type { PayrollRunFilterKey } from '../payroll-run/dto/payroll-run-report.dto';
import type {
  PayrollRunReportDefinition,
  RunSourceContext,
  RunStaticColumn,
} from '../payroll-run/dto/payroll-run-report-definition.dto';
import {
  BUSINESS_UNIT,
  BY_EMPLOYEE,
  COST_CENTER,
  DATE_OF_JOINING,
  DEPARTMENT,
  EMPLOYEE,
  EMPLOYMENT_STATUS,
  JOB_TITLE,
  LOCATION,
  PAYROLL_TYPE,
  PAY_GROUP,
  SUB_DEPARTMENT,
  TYPE_LABEL,
  WORKER_TYPE,
  date,
  jsonNumber,
  periodIndex,
  text,
} from '../payroll-run/payroll-run-report.definitions';
import type { ReportFormat } from '../report.types';
import { LoanReportType as T } from './dto/loan-report.dto';

// --- SQL sources -----------------------------------------------------------------------

const CATEGORY = 'SALARY_ADVANCE';
/** The ledger's loans fall in Salary Advance only: other categories select nothing. */
const categoryMatch = (ctx: RunSourceContext) =>
  ctx.filters.loan_categories.length
    ? `'${CATEGORY}' = ANY(${ctx.bind(ctx.filters.loan_categories)}::text[])`
    : 'TRUE';

/** The day a timestamp falls on in the report time zone ($2). */
const localDay = (expr: string) => `(${expr} AT TIME ZONE $2)::date`;

/**
 * One row per loan (withdrawal) of the company with what was repaid of it:
 * the employee's repayments cover the oldest withdrawals first.
 */
const loans = (ctx: RunSourceContext, where: string[] = []) => `SELECT w.user_id, w.pay_group_id,
  w.loan_id, w.transaction_id, w.drawdown_number, w.amount AS loan_amount, w.released_at,
  ${localDay('w.released_at')} AS released_on,
  LEAST(w.amount, GREATEST(0, COALESCE(rp.total, 0) - (w.cumulative - w.amount))) AS repaid
FROM (
  SELECT l.user_id, l.id AS loan_id, l.transaction_id, NULLIF(TRIM(l.drawdown_number), '') AS drawdown_number,
    l.amount, l.created_at AS released_at,
    SUM(l.amount) OVER (PARTITION BY l.user_id ORDER BY l.created_at, l.id) AS cumulative,
    (SELECT p.payroll_pay_group_id::text FROM user_payroll p
      WHERE p.user_id = l.user_id AND p.deleted_at IS NULL ORDER BY p.updated_at DESC LIMIT 1) AS pay_group_id
  FROM loan l
  WHERE l.company_id = $1::uuid AND l.deleted_at IS NULL AND UPPER(l.transaction_type) = 'WITHDRAWAL'
) w
LEFT JOIN LATERAL (
  SELECT SUM(r.amount) AS total FROM loan r
  WHERE r.company_id = $1::uuid AND r.user_id = w.user_id AND r.deleted_at IS NULL
    AND UPPER(r.transaction_type) = 'REPAYMENT'
) rp ON TRUE
WHERE ${[ctx.payGroupMatch('w.pay_group_id'), categoryMatch(ctx), ...where].join('\n  AND ')}`;

/** Loans released in the Date Range. */
const releasedInRange = (ctx: RunSourceContext) =>
  loans(ctx, [
    `${localDay('w.released_at')} BETWEEN ${ctx.bind(ctx.filters.date_from)}::date AND ${ctx.bind(ctx.filters.date_to)}::date`,
  ]);

/** Loans not yet fully repaid. */
const outstanding = (ctx: RunSourceContext) =>
  `SELECT * FROM (${loans(ctx)}) o WHERE o.loan_amount - o.repaid > 0`;

/**
 * Finalized payslips of the month with a loan recovery (EMI), with the
 * employee's loans released by the end of the month.
 */
const monthlyEmis = (ctx: RunSourceContext) => {
  const p = ctx.filters.period!;
  const monthEnd = new Date(Date.UTC(p.year, p.month, 0)).toISOString().slice(0, 10);
  return `SELECT k.user_id, k.pay_group_id, k.calc_id, ${TYPE_LABEL('k')} AS payroll_type_label,
  ${jsonNumber("k.calculation_json -> 'loan_recovery'")} AS emi, ln.loan_amount, ln.released_on
FROM (${ctx.calcs([periodIndex(p)], `${jsonNumber("c.calculation_json -> 'loan_recovery'")} > 0`)}) k
LEFT JOIN LATERAL (
  SELECT SUM(l.amount) AS loan_amount, MAX(${localDay('l.created_at')}) AS released_on FROM loan l
  WHERE l.company_id = $1::uuid AND l.user_id = k.user_id AND l.deleted_at IS NULL
    AND UPPER(l.transaction_type) = 'WITHDRAWAL'
    AND ${localDay('l.created_at')} <= ${ctx.bind(monthEnd)}::date
) ln ON TRUE
WHERE ${categoryMatch(ctx)}`;
};

// --- Columns ---------------------------------------------------------------------------

const sqlMoney = (key: string, label: string, sql: string): RunStaticColumn => ({
  key,
  label,
  kind: 'money',
  sql,
});
const none = (
  key: string,
  label: string,
  kind: RunStaticColumn['kind'] = 'text',
): RunStaticColumn => ({
  key,
  label,
  kind,
  sql: kind === 'text' ? 'NULL::text' : kind === 'date' ? 'NULL::date' : 'NULL::numeric',
});

const ORG: RunStaticColumn[] = [
  PAY_GROUP,
  EMPLOYMENT_STATUS,
  WORKER_TYPE,
  JOB_TITLE,
  DEPARTMENT,
  SUB_DEPARTMENT,
  LOCATION,
  BUSINESS_UNIT,
  COST_CENTER,
];
const LOAN_AMOUNT = sqlMoney('loan_amount', 'Loan Amount', 'src.loan_amount');
const LOAN_CATEGORY = text('loan_category', 'Loan Category', "'Salary Advance'");
const OUTSTANDING = 'src.loan_amount - src.repaid';
const STATUS = text(
  'status',
  'Status',
  `CASE WHEN src.loan_amount - src.repaid > 0 THEN 'Active' ELSE 'Closed' END`,
);
const INTEREST_METHOD = none('interest_calculation_method', 'Interest Calculation Method');
const INTEREST_RATE = none('rate_of_interest', 'Rate Of Interest', 'percent');
const ZERO_INTEREST = (key: string, label: string) => sqlMoney(key, label, '0::numeric');
/** The ledger reference of the loan (Customise Columns only). */
const DRAWDOWN = text(
  'drawdown_number',
  'Drawdown Number',
  'COALESCE(src.drawdown_number, src.transaction_id)',
  { hidden: true },
);

// --- Definitions -----------------------------------------------------------------------

const ORG_FILTERS: PayrollRunFilterKey[] = [
  'employment_status',
  'job_title_ids',
  'cost_center_ids',
  'loan_categories',
  'business_unit_ids',
  'department_ids',
  'location_ids',
  'search',
  'column_filters',
];
const RANGE: PayrollRunFilterKey[] = ['pay_group_ids', 'date_range', ...ORG_FILTERS];
const MONTH: PayrollRunFilterKey[] = ['pay_group_ids', 'year', 'month'];
const XLSX: ReportFormat[] = ['xlsx'];
const BY_LOAN = `${BY_EMPLOYEE}, src.released_at, src.loan_id`;

const definitions: PayrollRunReportDefinition[] = [
  {
    output: 'view',
    formats: XLSX,
    type: T.REQUESTS,
    title: 'Loan Request Report',
    description: "View employees' loan request details.",
    filenameBase: 'loan-request-report',
    filters: RANGE,
    requiredFilters: ['date_range'],
    orderBy: BY_LOAN,
    columns: [
      ...EMPLOYEE,
      ...ORG,
      LOAN_AMOUNT,
      LOAN_CATEGORY,
      none('expected_month', 'Expected Month'),
      none('emi_start_month', 'EMI Start Month'),
      none('actual_repayment_term', 'Actual Repayment Term', 'number'),
      none('comment', 'Comment'),
      date('requested_on', 'Requested On', 'src.released_on'),
      text('requested_by', 'Requested By', 'e.employee_name'),
      // A ledger withdrawal is paid out when it is made.
      text('status', 'Status', "'Disbursed'"),
      none('action_taken_by', 'Action Taken By'),
      date('action_taken_on', 'Action Taken On', 'src.released_on'),
      DRAWDOWN,
    ],
    source: (ctx) => releasedInRange(ctx),
    totals: { loan_amount: 'loan_amount' },
  },
  {
    output: 'view',
    formats: XLSX,
    type: T.STATUS,
    title: 'Loan Status Report',
    description:
      "View employees' loan status details with repayment term, remaining term and outstanding amount.",
    filenameBase: 'loan-status-report',
    filters: RANGE,
    requiredFilters: ['date_range'],
    orderBy: BY_LOAN,
    columns: [
      ...EMPLOYEE,
      ...ORG,
      LOAN_AMOUNT,
      LOAN_CATEGORY,
      date('loan_released_on', 'Loan Released On', 'src.released_on'),
      STATUS,
      INTEREST_METHOD,
      INTEREST_RATE,
      none('emi_starts_from', 'EMI Starts From'),
      none('actual_repayment_term', 'Actual Repayment Term', 'number'),
      none('remaining_term', 'Remaining Term', 'number'),
      sqlMoney('outstanding_principal_amount', 'Outstanding Principal Amount', OUTSTANDING),
      ZERO_INTEREST('outstanding_interest_amount', 'Outstanding Interest Amount'),
      sqlMoney('total_outstanding_amount', 'Total Outstanding Amount', OUTSTANDING),
      none('notes', 'Notes'),
      DRAWDOWN,
    ],
    source: (ctx) => releasedInRange(ctx),
    totals: { loan_amount: 'loan_amount', total_outstanding_amount: 'total_outstanding_amount' },
  },
  {
    output: 'view',
    formats: XLSX,
    type: T.MONTHLY_EMI,
    title: 'Monthly Loan EMI Report',
    description:
      "View employees' monthly loan EMI details with EMI amount, payment mode and rate of interest.",
    filenameBase: 'monthly-loan-emi-report',
    filters: [...MONTH, ...ORG_FILTERS],
    requiredFilters: MONTH,
    orderBy: `${BY_EMPLOYEE}, src.calc_id`,
    columns: [
      ...EMPLOYEE,
      ...ORG,
      PAYROLL_TYPE,
      LOAN_AMOUNT,
      LOAN_CATEGORY,
      date('loan_released_date', 'Loan Released Date', 'src.released_on'),
      INTEREST_METHOD,
      INTEREST_RATE,
      text('emi_payment_mode', 'EMI Payment Mode', "'Payroll'"),
      sqlMoney('emi_principle_amount', 'EMI Principle Amount', 'src.emi'),
      ZERO_INTEREST('emi_interest_amount', 'EMI Interest Amount'),
      sqlMoney('total_emi_amount', 'Total EMI Amount', 'src.emi'),
    ],
    source: (ctx) => monthlyEmis(ctx),
    totals: { total_emi_amount: 'total_emi_amount' },
  },
  {
    output: 'view',
    formats: XLSX,
    type: T.OUTSTANDING,
    title: 'Outstanding Loan Report',
    description: 'View employees outstanding loan details.',
    filenameBase: 'outstanding-loan-report',
    filters: ['pay_group_ids', ...ORG_FILTERS],
    requiredFilters: [],
    orderBy: BY_LOAN,
    columns: [
      ...EMPLOYEE,
      DATE_OF_JOINING,
      ...ORG,
      LOAN_AMOUNT,
      text('category', 'Category', "'Loan'", { hidden: true }),
      LOAN_CATEGORY,
      date('loan_released_on', 'Loan Released On', 'src.released_on'),
      none('emi_amount', 'EMI Amount', 'money'),
      none('emi_deducts_from', 'EMI Deducts From'),
      STATUS,
      sqlMoney('total_repaid_principal', 'Total Repaid Principal', 'src.repaid'),
      ZERO_INTEREST('total_repaid_interest', 'Total Repaid Interest'),
      sqlMoney('total_repaid_amount', 'Total Repaid Amount', 'src.repaid'),
      sqlMoney('outstanding_principal_amount', 'Outstanding Principal Amount', OUTSTANDING),
      ZERO_INTEREST('outstanding_interest_amount', 'Outstanding Interest Amount'),
      sqlMoney('total_outstanding_amount', 'Total Outstanding Amount', OUTSTANDING),
      DRAWDOWN,
    ],
    source: (ctx) => outstanding(ctx),
    totals: { loan_amount: 'loan_amount', total_outstanding_amount: 'total_outstanding_amount' },
  },
];

export const LOAN_REPORT_DEFINITIONS: ReadonlyMap<string, PayrollRunReportDefinition> = new Map(
  definitions.map((definition) => [definition.type, definition]),
);
