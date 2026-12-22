/**
 * Payroll > Reports > Income Tax Reports and Audit Reports, on the payroll run
 * report engine. Sources:
 *
 * - employee_finance_declarations: investment declarations and proofs, rent
 *   and landlords, home loan lenders, previous employment, other income and
 *   the tax regime choice (financial year "2025-26");
 * - finalized payroll calculations of the financial year: the income tax
 *   snapshot (taxAndStat.incomeTax) and the tax withheld (taxAndStat.tax);
 * - payroll_run_input TDS_OVERRIDE rows; employee_perk;
 * - payment / statutory / identity info audit logs (finance audit).
 */
import type { PayrollRunFilterKey } from '../payroll-run/dto/payroll-run-report.dto';
import type {
  PayrollRunReportDefinition,
  RunColumn,
  RunRowData,
  RunSourceContext,
  RunStaticColumn,
  UnavailablePayrollRunReport,
} from '../payroll-run/dto/payroll-run-report-definition.dto';
import {
  ARREARS,
  BUSINESS_UNIT,
  BY_EMPLOYEE,
  COMPONENTS,
  COST_CENTER,
  DATE_OF_JOINING,
  DEPARTMENT,
  EMPLOYEE,
  EMPLOYMENT_STATUS,
  EMPLOYEE_NAME,
  EMPLOYEE_NUMBER,
  JOB_TITLE,
  LOCATION,
  ORG,
  ORG_FILTERS,
  PAYROLL_TYPE,
  PAY_GROUP,
  SUB_DEPARTMENT,
  XLSX,
  date,
  employeeCalcs,
  jsonNumber,
  monthCalcs,
  number,
  periodLabel,
  text,
} from '../payroll-run/payroll-run-report.definitions';
import { round2 } from '../payroll-run/payroll-run-report.amounts';
import { IncomeTaxReportType as T, PayrollAuditReportType } from './dto/income-tax-report.dto';
import {
  claimDetails,
  claimTotals,
  group80C,
  grossPaid,
  homeLoanInterest,
  hraExempted,
  otherIncome,
  otherIncomeTcs,
  otherIncomeTds,
  previousEmployerGross,
  regimeLabel,
  regimeOf,
  rentReceived,
  taxSnapshot,
  taxWithheld,
} from './income-tax-report.amounts';

// --- Columns ---------------------------------------------------------------------------

type Value = (row: RunRowData) => number | null;
const money = (key: string, label: string, value: Value, extra: Partial<RunStaticColumn> = {}) =>
  ({
    key,
    label,
    kind: 'money',
    value: (row: RunRowData) => {
      const v = value(row);
      return v === null ? null : round2(v);
    },
    ...extra,
  }) as RunStaticColumn;
const computed = (key: string, label: string, value: (row: RunRowData) => string | null) =>
  ({ key, label, kind: 'text', value }) as RunStaticColumn;
const sqlMoney = (key: string, label: string, sql: string): RunStaticColumn => ({
  key,
  label,
  kind: 'money',
  sql,
});

const PAN = text('pan_number', 'Pan Number', 'ex.pan_number');
const REGIME = computed('income_tax_regime', 'Income Tax Regime', regimeLabel);
/** Keka's order without Pay Group / Worker Type: status, job title, department, ... cost center. */
const ORG_SHORT = [
  EMPLOYMENT_STATUS,
  JOB_TITLE,
  DEPARTMENT,
  SUB_DEPARTMENT,
  LOCATION,
  BUSINESS_UNIT,
  COST_CENTER,
];

/** The annual tax computation of a row (cached per row). */
interface AnnualTax {
  available: boolean;
  actual: number;
  projected: number;
  current: number;
  previous: number;
  totalEarnings: number;
  pfEmployer: number;
  perquisites: number;
  grossSalaryHead: number;
  allowanceExemption: number;
  standardDeduction: number;
  section16: number;
  taxableSalary: number;
  rentReceived: number;
  section24: number;
  houseTaxable: number;
  otherIncome: number;
  totalGross: number;
  group80C: number;
  otherExemptions: number;
  taxableIncome: number;
  taxOnIncome: number;
  rebate: number;
  incomeTax: number;
  surcharge: number;
  cess: number;
  liability: number;
  paid: number;
  incomeTaxPaid: number;
  surchargePaid: number;
  cessPaid: number;
  tcs: number;
  error: string | null;
}

/** Self-occupied home loan interest allowed under section 24(b) (old regime). */
const SEC_24_LIMIT = 200000;
/** Standard deduction on the annual value of a let-out house. */
const LET_OUT_DEDUCTION = 0.3;

const cache = new WeakMap<RunRowData, AnnualTax>();
function annual(row: RunRowData): AnnualTax {
  const hit = cache.get(row);
  if (hit) return hit;
  const snap = taxSnapshot(row);
  const old = regimeOf(row) === 'OLD';
  const actual = grossPaid(row);
  const projected = snap ? Math.max(0, snap.annualGross - actual) : 0;
  const current = actual + projected;
  const previous = previousEmployerGross(row);
  const totalEarnings = current + previous;
  const perquisites = Number(row.src.perks ?? 0) || 0;
  const grossSalaryHead = totalEarnings + perquisites;
  const allowanceExemption = hraExempted(row);
  const standardDeduction = snap?.standardDeduction ?? 0;
  const section16 = standardDeduction + (old ? row.a.professional_tax : 0);
  const taxableSalary = Math.max(0, grossSalaryHead - allowanceExemption - section16);
  const rent = rentReceived(row);
  const section24 = old ? Math.min(SEC_24_LIMIT, homeLoanInterest(row)) : 0;
  const houseTaxable = rent * (1 - LET_OUT_DEDUCTION) - section24;
  const other = otherIncome(row);
  const pool = group80C(row);
  const liability = snap?.annualTax ?? 0;
  const surcharge = snap?.surcharge ?? 0;
  const cess = snap?.cess ?? 0;
  const rebate = snap?.rebate ?? 0;
  const taxOnIncome = liability - cess - surcharge + rebate;
  const incomeTax = taxOnIncome - rebate;
  const paid = taxWithheld(row);
  // TDS pays the whole liability; split what was paid in the same proportions.
  const share = (part: number) => (liability > 0 ? (paid * part) / liability : 0);
  const calcs = Array.isArray(row.src.calcs) ? row.src.calcs.length : 0;
  const result: AnnualTax = {
    available: !!snap,
    actual,
    projected,
    current,
    previous,
    totalEarnings,
    pfEmployer: row.a.pf_employer,
    perquisites,
    grossSalaryHead,
    allowanceExemption,
    standardDeduction,
    section16,
    taxableSalary,
    rentReceived: rent,
    section24,
    houseTaxable,
    otherIncome: other,
    totalGross: taxableSalary + houseTaxable + other,
    group80C: pool,
    otherExemptions: Math.max(0, (snap?.chapterVIA ?? 0) - pool),
    taxableIncome: snap?.taxableIncome ?? 0,
    taxOnIncome,
    rebate,
    incomeTax,
    surcharge,
    cess,
    liability,
    paid,
    incomeTaxPaid: liability > 0 ? share(incomeTax) : paid,
    surchargePaid: share(surcharge),
    cessPaid: share(cess),
    tcs: otherIncomeTcs(row),
    error: snap
      ? null
      : calcs
        ? 'Income tax was not calculated in the finalized payroll of the financial year.'
        : 'No finalized payroll in the financial year.',
  };
  cache.set(row, result);
  return result;
}

/** A figure of the annual tax computation (empty when payroll has no tax computation). */
const tax = (key: string, label: string, pick: (a: AnnualTax) => number) =>
  money(key, label, (row) => {
    const a = annual(row);
    return a.available ? pick(a) : null;
  });
/** A figure that does not need the payroll tax computation. */
const always = (key: string, label: string, pick: (a: AnnualTax) => number) =>
  money(key, label, (row) => pick(annual(row)));

const EARNINGS = [
  tax('earnings_from_current_employer', 'Earnings from Current Employer', (a) => a.current),
  always('earnings_from_previous_employer', 'Earnings from Previous Employer', (a) => a.previous),
  tax('total_earnings', 'Total Earnings', (a) => a.totalEarnings),
];
const LESS = [
  always('less_total_employer_share', 'Less: Total Employer Share', () => 0),
  always(
    'less_total_non_monetary_perquisites_17_2_viii',
    'Less: Total Non Monetary Perquisites (17(2)(VIII))',
    () => 0,
  ),
  always('less_total_other_deductions', 'Less: Total Other Deductions', () => 0),
  tax('total_salary_received', 'Total Salary Received', (a) => a.totalEarnings),
  always('outside_payroll_bonuses_income', 'Outside Payroll Bonuses Income', () => 0),
  always('outside_payroll_over_time_income', 'Outside Payroll Over time Income', () => 0),
  always('perquisites_taxable_income', 'Perquisites Taxable Income', (a) => a.perquisites),
  tax('gross_under_salary_head', 'Gross Under Salary Head', (a) => a.grossSalaryHead),
];
const HOUSE_AND_OTHER = (section24: boolean): RunColumn[] => [
  always('total_annual_rent_received', 'Total Annual Rent Received', (a) => a.rentReceived),
  ...(section24 ? [always('section24_exemption', 'Section24 Exemption', (a) => a.section24)] : []),
  always(
    'taxable_income_under_house_property_head',
    'Taxable Income Under House Property Head',
    (a) => a.houseTaxable,
  ),
  always(
    'total_income_under_othersources_head',
    'Total Income Under OtherSources Head',
    (a) => a.otherIncome,
  ),
  always(
    'taxable_income_under_othersources_head',
    'Taxable Income Under OtherSources Head',
    (a) => a.otherIncome,
  ),
  tax('total_gross_under_all_heads', 'Total Gross Under All Heads', (a) => a.totalGross),
];
const LIABILITY = [
  tax('tax_on_taxable_income', 'Tax On Taxable Income', (a) => a.taxOnIncome),
  tax('tax_exemption_under_rebate', 'Tax Exemption Under Rebate', (a) => a.rebate),
  tax('income_tax', 'Income Tax', (a) => a.incomeTax),
  tax('raw_surcharge', 'Raw Surcharge', (a) => a.surcharge),
  tax('relief_on_surcharge', 'Relief On Surcharge', () => 0),
  tax('net_surcharge', 'Net Surcharge', (a) => a.surcharge),
  tax('cess', 'Cess', (a) => a.cess),
  tax('total_tax_liability', 'Total Tax Liability', (a) => a.liability),
];
const PAID = [
  tax('income_tax_paid', 'Income Tax Paid', (a) => a.incomeTaxPaid),
  tax('cess_paid', 'Cess Paid', (a) => a.cessPaid),
  tax('surcharge_paid', 'Surcharge Paid', (a) => a.surchargePaid),
];
const PAYABLE = [
  tax('income_tax_payable', 'Income Tax Payable', (a) => a.incomeTax - a.incomeTaxPaid),
  tax('cess_payable', 'Cess Payable', (a) => a.cess - a.cessPaid),
  tax('surcharge_payable', 'Surcharge Payable', (a) => a.surcharge - a.surchargePaid),
  tax('total_tax_payable', 'Total Tax Payable', (a) => a.liability - a.paid),
];
const TAXABLE = tax(
  'total_taxable_income_under_all_heads',
  'Total Taxable Income Under All Heads',
  (a) => a.taxableIncome,
);
const TAXABLE_SALARY = tax(
  'taxable_income_under_head_salaries',
  'Taxable Income Under Head Salaries',
  (a) => a.taxableSalary,
);

// --- Sources ---------------------------------------------------------------------------

const fyBounds = (ctx: RunSourceContext) => {
  const fy = ctx.filters.financial_year!;
  return {
    startYear: fy.from.year,
    start: `${fy.from.year}-04-01`,
    end: `${fy.to.year}-03-31`,
  };
};

/** Declarations of the financial year (a "2025-26" year starts in 2025). */
const fyDeclarations = (ctx: RunSourceContext, alias = 'd') =>
  `${alias}.organization_id = $1::uuid AND ${alias}.deleted_at IS NULL
    AND substring(${alias}.financial_year from '\\d{4}') = ${ctx.bind(String(fyBounds(ctx).startYear))}`;

/** Per employee, the declarations of the year as JSON. */
const declarationsSql = (ctx: RunSourceContext) => `
SELECT d.employee_id AS user_id,
  jsonb_agg(jsonb_build_object(
    'key', d.section_key, 'section', d.section, 'category', d.category,
    'declared', d.declared_amount, 'approved', d.approved_amount, 'status', d.status,
    'regime', d.tax_regime, 'details', d.details,
    'proofs', CASE WHEN jsonb_typeof(d.proofs) = 'array' THEN jsonb_array_length(d.proofs) ELSE 0 END)
    ORDER BY d.updated_at, d.employee_finance_declaration_id) AS decls
FROM employee_finance_declarations d
WHERE ${fyDeclarations(ctx)}
GROUP BY d.employee_id`;

/** Perks effective in the year (taxable perquisites). */
const perksSql = (ctx: RunSourceContext) => {
  const { start, end } = fyBounds(ctx);
  return `SELECT p.user_id, SUM(p.amount) AS perks
FROM employee_perk p
WHERE p.company_id = $1::uuid AND p.deleted_at IS NULL AND LOWER(COALESCE(p.status, 'active')) = 'active'
  AND p.effective_from BETWEEN ${ctx.bind(start)}::date AND ${ctx.bind(end)}::date
GROUP BY p.user_id`;
};

/** Declarations made (pending or approved claims) and how many have a proof. */
const proofsSql = (ctx: RunSourceContext) => `
SELECT d.employee_id AS user_id,
  COUNT(*) FILTER (WHERE d.made) AS made,
  COUNT(*) FILTER (WHERE d.made AND d.has_proof) AS submitted
FROM (
  SELECT d.employee_id,
    UPPER(d.status) IN ('SUBMITTED', 'PENDING', 'APPROVED')
      AND d.section_key NOT IN ('tax_regime_selection', 'previous_employment') AS made,
    jsonb_typeof(d.proofs) = 'array' AND jsonb_array_length(d.proofs) > 0 AS has_proof
  FROM employee_finance_declarations d
  WHERE ${fyDeclarations(ctx)}
) d
GROUP BY d.employee_id`;

/**
 * Employees of the report: those with finalized payroll in the pay group in
 * the financial year, and those currently in the pay group who were employed
 * during it; with their payroll, declarations and perks of the year.
 */
const population = (ctx: RunSourceContext, opts: { proofs?: boolean } = {}) => {
  const fy = ctx.filters.financial_year!;
  const { start, end } = fyBounds(ctx);
  const proofs = opts.proofs
    ? `,
  COALESCE(ps.made, 0) AS made, COALESCE(ps.submitted, 0) AS submitted,
  CASE WHEN COALESCE(ps.submitted, 0) >= COALESCE(ps.made, 0) THEN 'COMPLETED' ELSE 'PENDING' END AS proof_status`
    : '';
  const sql = `SELECT e.user_id, COALESCE(k.pay_group_id, e.pay_group_id) AS pay_group_id,
  k.calcs, d.decls, pk.perks${proofs}
FROM e
LEFT JOIN ex x ON x.user_id = e.user_id
LEFT JOIN (${employeeCalcs(ctx, fy.from, fy.to)}) k ON k.user_id = e.user_id
LEFT JOIN (${declarationsSql(ctx)}) d ON d.user_id = e.user_id
LEFT JOIN (${perksSql(ctx)}) pk ON pk.user_id = e.user_id${
    opts.proofs ? `\nLEFT JOIN (${proofsSql(ctx)}) ps ON ps.user_id = e.user_id` : ''
  }
WHERE k.user_id IS NOT NULL OR (${ctx.payGroupMatch('e.pay_group_id')}
  AND (e.date_of_joining IS NULL OR e.date_of_joining <= ${ctx.bind(end)}::date)
  AND (x.exit_date IS NULL OR x.exit_date >= ${ctx.bind(start)}::date))`;
  const statuses = ctx.filters.proof_submission_statuses;
  return opts.proofs && statuses.length
    ? `SELECT * FROM (${sql}) p WHERE p.proof_status = ANY(${ctx.bind(statuses)}::text[])`
    : sql;
};

/** One row per declaration of a section (rent, home loan) of employees in the pay group. */
const declarationRows = (ctx: RunSourceContext, section: string, extra = '') => `
SELECT d.employee_id AS user_id, e2.pay_group_id, d.employee_finance_declaration_id AS declaration_id,
  d.details, d.declared_amount, d.approved_amount, d.status
FROM employee_finance_declarations d
JOIN e e2 ON e2.user_id = d.employee_id
WHERE ${fyDeclarations(ctx)} AND d.section_key = ${ctx.bind(section)}
  AND UPPER(d.status) NOT IN ('DRAFT', 'REJECTED', 'CANCELLED')
  AND ${ctx.payGroupMatch('e2.pay_group_id')}${extra}`;

const MONTH_NAMES = [
  'JAN',
  'FEB',
  'MAR',
  'APR',
  'MAY',
  'JUN',
  'JUL',
  'AUG',
  'SEP',
  'OCT',
  'NOV',
  'DEC',
];

/** One row per month of previous employment income (optionally one month). */
const previousEmploymentRows = (ctx: RunSourceContext) => {
  const p = ctx.filters.period;
  const sql = `SELECT d.employee_id AS user_id, e2.pay_group_id, m.value AS month_row,
  CASE WHEN (m.value ->> 'month') ~ '^\\d+$' THEN (m.value ->> 'month')::int
    ELSE array_position(ARRAY['${MONTH_NAMES.join("','")}'], UPPER(LEFT(m.value ->> 'month', 3))) END AS month_no,
  COALESCE(NULLIF(m.value ->> 'year', '')::int, substring(m.value ->> 'month' from '\\d{4}')::int) AS year_no
FROM employee_finance_declarations d
JOIN e e2 ON e2.user_id = d.employee_id
CROSS JOIN LATERAL jsonb_array_elements(
  CASE WHEN jsonb_typeof(d.details -> 'months') = 'array' THEN d.details -> 'months' ELSE '[]'::jsonb END) m
WHERE ${fyDeclarations(ctx)} AND d.section_key = 'previous_employment'
  AND UPPER(d.status) NOT IN ('DRAFT', 'REJECTED', 'CANCELLED')
  AND ${ctx.payGroupMatch('e2.pay_group_id')}`;
  return p
    ? `SELECT * FROM (${sql}) r WHERE r.month_no = ${ctx.bind(p.month)} AND r.year_no = ${ctx.bind(p.year)}`
    : sql;
};

/** TDS overrides of the year with the month's finalized gross and regular TDS. */
const tdsOverrides = (ctx: RunSourceContext) => {
  const { start, end } = fyBounds(ctx);
  return `SELECT i.employee_id AS user_id, i.pay_group_id::text AS pay_group_id, i.run_start_date,
  i.run_end_date, i.amount, i.details, i.comment, c.gross_earnings, c.tax
FROM payroll_run_input i
LEFT JOIN LATERAL (
  SELECT c.gross_earnings, c.calculation_json -> 'taxAndStat' AS tax
  FROM payroll_employee_calculations c
  WHERE c.organization_id = $1::uuid AND c.employee_id = i.employee_id AND c.deleted_at IS NULL
    AND c.status = 'FINALIZED' AND c.run_start_date = i.run_start_date
  ORDER BY c.created_at DESC LIMIT 1
) c ON TRUE
WHERE i.organization_id = $1::uuid AND i.section = 'TDS_OVERRIDE' AND i.deleted_at IS NULL
  AND COALESCE(i.status, 'ACTIVE') = 'ACTIVE'
  AND i.run_start_date BETWEEN ${ctx.bind(start)}::date AND ${ctx.bind(end)}::date
  AND ${ctx.payGroupMatch('i.pay_group_id::text')}`;
};

// --- Value helpers ---------------------------------------------------------------------

const obj = (value: unknown): Record<string, unknown> =>
  value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
const num = (value: unknown) => (Number.isFinite(Number(value)) ? Number(value) : 0);

/** Previous employment month values (stored as values{} or flat). */
const prevValues = (row: RunRowData) => {
  const month = obj(row.src.month_row);
  return { ...obj(month.components), ...month, ...obj(month.values) };
};

/** Withheld tax of a month split as the annual liability is (raw tax, surcharge, cess). */
function monthlyTax(row: RunRowData) {
  const calc = obj((Array.isArray(row.src.calcs) ? row.src.calcs : [])[0]);
  const taxAndStat = obj(obj(calc.calculation_json).taxAndStat);
  const tax = num(taxAndStat.tax);
  const snapshot = obj(taxAndStat.incomeTax);
  const annualTax = num(snapshot.annualTax);
  const share = (part: unknown) => (annualTax > 0 ? (tax * num(part)) / annualTax : 0);
  const surcharge = share(snapshot.surcharge);
  const cess = share(snapshot.cess);
  return { tax, surcharge, cess, raw: tax - surcharge - cess };
}

const fyLabel = (row: RunRowData) => {
  const fy = row.filters.financial_year;
  return fy ? `APR ${fy.from.year} - MAR ${fy.to.year}` : null;
};

const OWNERS = `jsonb_array_elements(CASE WHEN jsonb_typeof(src.details -> 'owners') = 'array'
  THEN src.details -> 'owners' ELSE '[]'::jsonb END)`;
const ADDRESS = (expr: string) =>
  `NULLIF(CONCAT_WS(', ', NULLIF(TRIM(${expr} ->> 'line1'), ''), NULLIF(TRIM(${expr} ->> 'line2'), ''),
    NULLIF(TRIM(${expr} ->> 'city'), ''), NULLIF(TRIM(${expr} ->> 'state'), ''),
    NULLIF(TRIM(${expr} ->> 'postalCode'), '')), '')`;

// --- Definitions -----------------------------------------------------------------------

const FY: PayrollRunFilterKey[] = ['pay_group_ids', 'financial_year'];
const FY_ORG = [...FY, ...ORG_FILTERS];
const common = { output: 'view' as const, formats: XLSX, orderBy: BY_EMPLOYEE };

const definitions: PayrollRunReportDefinition[] = [
  {
    ...common,
    type: T.ANNUAL_HRA,
    title: 'Annual HRA Reports',
    description: 'View annual HRA exemption report for the selected financial year.',
    filenameBase: 'annual-hra-report',
    filters: FY_ORG,
    requiredFilters: FY,
    columns: [
      ...EMPLOYEE,
      PAN,
      ...ORG_SHORT,
      REGIME,
      money('total_hra_exempted', 'Total HRA Exempted', hraExempted),
    ],
    source: (ctx) => population(ctx),
  },
  {
    ...common,
    type: T.ANNUAL_TAX_DETAILED,
    title: 'Annual Income Tax Detailed Report',
    description:
      'View annual income tax detailed report with annual salary component breakup and exemptions.',
    filenameBase: 'annual-income-tax-detailed-report',
    filters: FY_ORG,
    requiredFilters: FY,
    columns: [
      ...EMPLOYEE,
      PAN,
      EMPLOYMENT_STATUS,
      DATE_OF_JOINING,
      ...ORG_SHORT.slice(1),
      REGIME,
      COMPONENTS,
      ARREARS,
      ...EARNINGS,
      always(
        'provident_fund_employer_s_share',
        " - Provident Fund Employer's Share",
        (a) => a.pfEmployer,
      ),
      ...LESS,
      tax(
        '19_formerly_16_ia_standard_deduction',
        '19 (Formerly 16(ia)) - Standard Deduction',
        (a) => a.standardDeduction,
      ),
      TAXABLE_SALARY,
      ...HOUSE_AND_OTHER(false),
      TAXABLE,
      ...LIABILITY,
      ...PAID,
      always('tds_already_paid_on_perk', 'TDS already paid on Perk', () => 0),
      tax('total_tds_deducted', 'Total TDS deducted', (a) => a.paid),
      always('total_tcs_collected', 'Total TCS collected', (a) => a.tcs),
      tax('total_tax_paid', 'Total Tax Paid', (a) => a.paid + a.tcs),
      ...PAYABLE,
    ],
    source: (ctx) => population(ctx),
  },
  {
    ...common,
    type: T.ANNUAL_TAX,
    title: 'Annual Income Tax Report',
    description: "View annual income tax report of employees' for selected financial year.",
    filenameBase: 'annual-income-tax-report',
    filters: FY_ORG,
    requiredFilters: FY,
    columns: [
      ...EMPLOYEE,
      PAN,
      EMPLOYMENT_STATUS,
      DATE_OF_JOINING,
      ...ORG_SHORT.slice(1),
      REGIME,
      tax('actual_salary', 'Actual Salary', (a) => a.actual),
      tax('projected_salary', 'Projected Salary', (a) => a.projected),
      ...EARNINGS,
      ...LESS,
      always('total_allowance_exemption', 'Total Allowance Exemption', (a) => a.allowanceExemption),
      tax('total_section_16_exemption', 'Total section 16 Exemption', (a) => a.section16),
      TAXABLE_SALARY,
      ...HOUSE_AND_OTHER(true),
      always('group1_5lac_exemptions', 'Group1.5Lac Exemptions', (a) => a.group80C),
      tax('other_tax_exemptions', 'Other tax Exemptions', (a) => a.otherExemptions),
      TAXABLE,
      ...LIABILITY,
      ...PAID,
      tax('total_tax_paid', 'Total Tax Paid', (a) => a.paid),
      ...PAYABLE,
      computed('error_message', 'Error Message', (row) => annual(row).error),
    ],
    source: (ctx) => population(ctx),
  },
  {
    ...common,
    type: T.DECLARATION_BREAKUP,
    title: 'Investment Declaration Breakup Report',
    description:
      'View section wise breakup of declaration done by employees with pending, approved and rejected declarations.',
    filenameBase: 'investment-declaration-breakup-report',
    filters: FY_ORG,
    requiredFilters: FY,
    columns: [
      ...EMPLOYEE,
      PAN,
      ...ORG_SHORT,
      REGIME,
      COMPONENTS,
      ARREARS,
      money('requested_claim', 'Requested Claim', (r) => claimTotals(r).requested),
      money('pending_claim', 'Pending Claim', (r) => claimTotals(r).pending),
      money('rejected_claim', 'Rejected Claim', (r) => claimTotals(r).rejected),
      money('approved_claim', 'Approved Claim', (r) => claimTotals(r).approved),
      money('tds_deducted_on_other_income', 'TDS deducted on other income', otherIncomeTds),
      money(
        'tcs_collected_on_high_value_transactions',
        'TCS Collected on high value transactions',
        otherIncomeTcs,
      ),
    ],
    source: (ctx) => population(ctx),
  },
  {
    ...common,
    type: T.DECLARATION_DETAILED,
    title: 'Investment Declaration Detailed Report',
    description:
      'View detailed summary of employee investment declarations with declared and accepted amount.',
    filenameBase: 'investment-declaration-detailed-report',
    filters: FY_ORG,
    requiredFilters: FY,
    columns: [
      ...EMPLOYEE,
      ...ORG_SHORT,
      money('requested_claim', 'Requested Claim', (r) => claimTotals(r).requested),
      money('approved_claim', 'Approved Claim', (r) => claimTotals(r).approved),
      computed('details', 'Details', claimDetails),
    ],
    source: (ctx) => population(ctx),
  },
  {
    ...common,
    type: T.DECLARATION_SUMMARY,
    title: 'Investment Declaration Summary Report',
    description:
      'View overall IT declaration done by employees with approved and rejected declarations.',
    filenameBase: 'investment-declaration-summary-report',
    filters: FY_ORG,
    requiredFilters: FY,
    columns: [
      ...EMPLOYEE,
      ...ORG_SHORT,
      money('requested_claim', 'Requested Claim', (r) => claimTotals(r).requested),
      money('approved_claim', 'Approved Claim', (r) => claimTotals(r).approved),
      money('rejected_claim', 'Rejected Claim', (r) => claimTotals(r).rejected),
      money('pending_claim', 'Pending Claim', (r) => claimTotals(r).pending),
      number('document_count', 'Document Count', (r) => claimTotals(r).documents),
    ],
    source: (ctx) => population(ctx),
  },
  {
    ...common,
    type: T.LENDER_DETAILS,
    title: 'Lender Details Report',
    description: 'View lender details report for the selected financial year.',
    filenameBase: 'lender-details-report',
    filters: FY_ORG,
    requiredFilters: FY,
    columns: [
      ...EMPLOYEE,
      ...ORG_SHORT,
      text('lender_name', 'Lender Name', "src.details #>> '{loanInterest,lenderName}'"),
      text('lender_pan_number', 'Lender Pan Number', "src.details #>> '{loanInterest,lenderPan}'"),
      text(
        'purpose_of_loan',
        'Purpose of Loan',
        "INITCAP(REPLACE(NULLIF(TRIM(src.details #>> '{loanInterest,purpose}'), ''), '_', ' '))",
      ),
    ],
    source: (ctx) =>
      declarationRows(
        ctx,
        'house_property_owned',
        "\n  AND NULLIF(TRIM(d.details #>> '{loanInterest,lenderName}'), '') IS NOT NULL",
      ),
    orderBy: `${BY_EMPLOYEE}, src.declaration_id`,
  },
  {
    ...common,
    type: T.MONTHLY_TAX_STATEMENT,
    title: 'Monthly Income Tax Statement',
    description: 'View monthly income tax statement of the selected month.',
    filenameBase: 'monthly-income-tax-statement',
    filters: ['country', 'pay_group_ids', 'year', 'month', ...ORG_FILTERS],
    requiredFilters: ['pay_group_ids', 'year', 'month'],
    columns: [
      ...EMPLOYEE,
      ...ORG_SHORT,
      DATE_OF_JOINING,
      PAN,
      PAYROLL_TYPE,
      computed('tax_regime', 'Tax Regime', regimeLabel),
      sqlMoney('grossamount', 'GrossAmount', 'src.gross_amount'),
      money('raw_tax', 'Raw Tax', (r) => monthlyTax(r).raw),
      money('surcharge', 'Surcharge', (r) => monthlyTax(r).surcharge),
      money('cess', 'Cess', (r) => monthlyTax(r).cess),
      money('income_tax', 'Income Tax', (r) => monthlyTax(r).tax),
    ],
    source: (ctx) =>
      `SELECT m.*, (m.calcs -> 0 ->> 'gross_earnings')::numeric AS gross_amount FROM (${monthCalcs(ctx)}) m`,
    orderBy: `${BY_EMPLOYEE}, src.payroll_type_label`,
    totals: {
      total_tax_amount: 'income_tax',
      total_raw_tax: 'raw_tax',
      total_surcharge: 'surcharge',
      total_cess: 'cess',
    },
  },
  {
    ...common,
    type: T.PREVIOUS_EMPLOYMENT,
    title: 'Previous Employment Report',
    description: 'View employees previous income details.',
    filenameBase: 'previous-employment-report',
    filters: [...FY, 'year', 'month', ...ORG_FILTERS],
    requiredFilters: FY,
    columns: [
      ...EMPLOYEE,
      PAY_GROUP,
      ...ORG,
      computed('financial_year', 'Financial Year', fyLabel),
      text('month', 'Month', "to_char(make_date(src.year_no, src.month_no, 1), 'Mon YYYY')"),
      computed('income_source', 'Income Source', () => 'Previous Employer'),
      {
        key: 'no_of_pay_days',
        label: 'No Of Pay Days',
        kind: 'number',
        value: (r) => {
          const v = prevValues(r);
          const days = v.payDays ?? v.pay_days ?? v.noOfPayDays;
          return days === undefined || days === null ? null : num(days);
        },
      },
      money('gross_amount', 'Gross Amount', (r) => num(prevValues(r).gross)),
      money('net_pay', 'Net Pay', (r) => {
        const v = prevValues(r);
        return (
          num(v.gross) -
          num(v.employeeProvidentFund) -
          num(v.esi) -
          num(v.lwf) -
          num(v.professionalTax) -
          num(v.incomeTax)
        );
      }),
    ],
    source: previousEmploymentRows,
    orderBy: `${BY_EMPLOYEE}, src.year_no, src.month_no`,
  },
  {
    ...common,
    type: T.PROOF_SUBMISSION,
    title: 'Proof Submission Report',
    description: 'View the detailed summary of employee investment Proof Submission Status.',
    filenameBase: 'proof-submission-report',
    filters: [...FY, 'proof_submission_status', ...ORG_FILTERS],
    requiredFilters: FY,
    columns: [
      ...EMPLOYEE,
      ...ORG_SHORT,
      PAN,
      REGIME,
      number('no_of_declarations_made', 'No of Declarations Made', (r) => num(r.src.made)),
      number('no_of_proofs_required', 'No of Proofs Required', (r) => num(r.src.made)),
      number('no_of_proofs_submitted', 'No of Proofs Submitted', (r) => num(r.src.submitted)),
      text(
        'proof_submission_status',
        'Proof Submission Status',
        "CASE src.proof_status WHEN 'COMPLETED' THEN 'Completed' ELSE 'Pending' END",
      ),
    ],
    source: (ctx) => population(ctx, { proofs: true }),
  },
  {
    ...common,
    type: T.RENT_LANDLORD,
    title: 'Rent Paid & Landlord Details',
    description: 'View employee rent paid and landlord details for the selected financial year.',
    filenameBase: 'rent-paid-landlord-details',
    filters: FY_ORG,
    requiredFilters: FY,
    columns: [
      ...EMPLOYEE,
      ...ORG_SHORT,
      text('from_month', 'From Month', "src.details #>> '{rentalPeriod,fromLabel}'"),
      text('to_month', 'To Month', "src.details #>> '{rentalPeriod,toLabel}'"),
      text(
        'address',
        'Address',
        "NULLIF(CONCAT_WS(', ', NULLIF(TRIM(src.details #>> '{address,line1}'), ''), NULLIF(TRIM(src.details #>> '{address,line2}'), '')), '')",
      ),
      text('city', 'City', "src.details #>> '{address,city}'"),
      sqlMoney('rent_paid', 'Rent Paid', 'src.declared_amount'),
      text(
        'landlord_name',
        'Landlord Name',
        `(SELECT string_agg(NULLIF(TRIM(o ->> 'name'), ''), ', ') FROM ${OWNERS} o)`,
      ),
      text(
        'landlord_address',
        'Landlord Address',
        `(SELECT string_agg(CASE WHEN (o ->> 'addressSameAsRentalAddress') = 'true'
          THEN ${ADDRESS("src.details -> 'address'")} ELSE ${ADDRESS("o -> 'address'")} END, '; ') FROM ${OWNERS} o)`,
      ),
      text(
        'landlord_pan',
        'Landlord PAN',
        `(SELECT string_agg(NULLIF(TRIM(o ->> 'panNumber'), ''), ', ') FROM ${OWNERS} o)`,
      ),
      text(
        'signed_declaration',
        'Signed Declaration',
        `CASE WHEN EXISTS (SELECT 1 FROM ${OWNERS} o WHERE jsonb_typeof(o -> 'declarationLetter') = 'object') THEN 'Yes' ELSE 'No' END`,
      ),
    ],
    source: (ctx) => declarationRows(ctx, 'house_property_rented'),
    orderBy: `${BY_EMPLOYEE}, src.declaration_id`,
  },
  {
    ...common,
    type: T.TDS_OVERRIDES,
    title: 'TDS Overrides',
    description: "View employees' TDS override report with override range and comment.",
    filenameBase: 'tds-overrides',
    filters: FY_ORG,
    requiredFilters: FY,
    columns: [
      ...EMPLOYEE,
      ...ORG_SHORT,
      sqlMoney('gross_salary', 'Gross Salary', 'src.gross_earnings'),
      sqlMoney(
        'regular_tds',
        'Regular TDS',
        `CASE WHEN jsonb_typeof(src.tax #> '{regular,tds}') = 'number' THEN ${jsonNumber("src.tax #> '{regular,tds}'")}
          ELSE ${jsonNumber("src.tax #> '{incomeTax,projectedMonthlyTds}'")} END`,
      ),
      sqlMoney(
        'tds_override',
        'TDS Override',
        `COALESCE(src.amount, ${jsonNumber("src.details -> 'employee_override_amount'")})`,
      ),
      text(
        'override_range',
        'Override Range',
        `CASE WHEN src.run_end_date IS NULL OR to_char(src.run_start_date, 'YYYYMM') = to_char(src.run_end_date, 'YYYYMM')
          THEN to_char(src.run_start_date, 'Mon YYYY')
          ELSE to_char(src.run_start_date, 'Mon YYYY') || ' - ' || to_char(src.run_end_date, 'Mon YYYY') END`,
      ),
      text('comment', 'Comment', 'src.comment'),
    ],
    source: tdsOverrides,
    orderBy: `${BY_EMPLOYEE}, src.run_start_date`,
  },
];

export const INCOME_TAX_REPORT_DEFINITIONS: ReadonlyMap<string, PayrollRunReportDefinition> =
  new Map(definitions.map((definition) => [definition.type, definition]));

/** Income tax reports HRMS has no data for: listed, but cannot run. */
export const UNAVAILABLE_INCOME_TAX_REPORTS: ReadonlyMap<string, UnavailablePayrollRunReport> =
  new Map(
    (
      [
        {
          type: T.TAX_ON_LOAN_PERQUISITE,
          title: 'Tax On Interest free or Concessional Loan Perquisite',
          description:
            'View the increase in tax due to interest free or concessional loan perquisite given to the employee.',
          reason:
            'HRMS has no employer loans with a loan category and interest rate (only salary advance drawdowns), and does not value loan perquisites or the tax they add.',
          filters: [...FY, 'employment_status', 'business_unit_ids', 'department_ids'],
          requiredFilters: FY,
          columns: [
            'Employee Number',
            'Employee Name',
            'Employment Status',
            'Department',
            'Sub Department',
            'Income Tax Regime',
            'Loan Category',
            'Perk Amount',
            'Regular Tax',
            'New Tax',
            'Tax Difference',
          ],
          formats: XLSX,
        },
        {
          type: T.TAX_ON_PERK,
          title: 'Tax On Perk/Perquisites',
          description: 'View tax on prequisites assigned to the employees.',
          reason:
            'HRMS records perk amounts (employee_perk) but does not work out the tax with and without each perk.',
          filters: [...FY, 'employment_status', 'business_unit_ids', 'department_ids'],
          requiredFilters: FY,
          columns: [],
          formats: XLSX,
        },
        {
          type: T.TAX_SURGE,
          title: 'Tax Surge Report',
          description:
            'Here you can view the increase in tax due to bonus/adhoc payments that are going to be paid to the employees.',
          reason:
            'HRMS calculates one income tax figure per payroll month; it does not keep the tax without the bonus / ad-hoc payment, so the increase cannot be shown.',
          filters: [...FY, 'month', 'employment_status', 'business_unit_ids', 'department_ids'],
          requiredFilters: [...FY, 'month'],
          columns: [
            'Employee Number',
            'Employee Name',
            'Employment Status',
            'Department',
            'Month',
            'Sub Department',
            'Income Tax Regime',
            'Bonus Paid',
            'Adhoc Allowance Paid',
            'Regular Tax',
            'New Tax',
            'Tax Difference',
          ],
          formats: XLSX,
        },
      ] satisfies UnavailablePayrollRunReport[]
    ).map((report) => [report.type, report]),
  );

// --- Audit Reports ---------------------------------------------------------------------

const humanise = (sql: string) => `INITCAP(REPLACE(NULLIF(TRIM(${sql}), ''), '_', ' '))`;

/**
 * Changes to employees' finances: payment information (bank, payment mode),
 * statutory information (PF, ESI, PT, LWF) and identity information (PAN,
 * Aadhaar) audit logs of HRMS, one row per changed field.
 */
const financeAudit = (ctx: RunSourceContext) => {
  const from = ctx.bind(ctx.filters.date_from);
  const to = ctx.bind(ctx.filters.date_to);
  const logs = (table: string, id: string, activity: string) => `
  SELECT l.${id}::text AS request_id, l.employee_user_id, l.created_at, ${activity} AS activity,
    l.module, l.action, l.changes, l.comment, l.performed_by_name, l.performed_by_user_id
  FROM ${table} l
  WHERE l.company_id = $1::uuid AND l.deleted_at IS NULL
    AND (l.created_at AT TIME ZONE $2)::date BETWEEN ${from}::date AND ${to}::date`;
  return `SELECT a.request_id, a.employee_user_id AS user_id, e2.pay_group_id, a.created_at,
  a.activity, a.module, a.action, a.comment, ch.value AS change,
  COALESCE(NULLIF(TRIM(a.performed_by_name), ''),
    NULLIF(TRIM(CONCAT_WS(' ', pi.first_name, pi.last_name)), '')) AS performed_by
FROM (${logs('payment_info_audit_log', 'payment_info_audit_log_id', "'Payment Information'")}
  UNION ALL${logs('statutory_info_audit_log', 'statutory_info_audit_log_id', humanise('l.activity_type'))}
  UNION ALL${logs('identity_info_audit_log', 'identity_info_audit_log_id', humanise('l.activity_type'))}
) a
JOIN e e2 ON e2.user_id = a.employee_user_id
LEFT JOIN payroll_pay_group lpg ON lpg.payroll_pay_group_id::text = e2.pay_group_id
LEFT JOIN business_units lbu ON lbu.id::text = e2.business_unit_id
LEFT JOIN user_info pi ON pi.user_id = a.performed_by_user_id AND pi.deleted_at IS NULL
CROSS JOIN LATERAL jsonb_array_elements(
  CASE WHEN jsonb_typeof(a.changes) = 'array' AND jsonb_array_length(a.changes) > 0
    THEN a.changes ELSE '[{}]'::jsonb END) ch
WHERE COALESCE(lpg.legal_entity_id, lbu.legal_entity_id)::text = ANY(${ctx.bind(ctx.filters.legal_entity_ids)}::text[])`;
};

const audit: PayrollRunReportDefinition = {
  type: PayrollAuditReportType.EMPLOYEE_FINANCE_AUDIT,
  title: 'Employee Finance Audit Report',
  description: 'View all the changes in employees finances for the selected date range.',
  filenameBase: 'employee-finance-audit-report',
  output: 'download',
  filters: ['legal_entity_ids', 'date_range'],
  requiredFilters: ['legal_entity_ids', 'date_range'],
  columns: [
    date('date', 'Date', '(src.created_at AT TIME ZONE $2)::date'),
    text('time', 'Time', "to_char(src.created_at AT TIME ZONE $2, 'HH12:MI AM')"),
    text('request_id', 'Request ID', 'src.request_id'),
    { ...EMPLOYEE_NUMBER, key: 'ee_number', label: 'EE Number' },
    EMPLOYEE_NAME,
    EMPLOYEE[2] as RunStaticColumn,
    text('activity', 'Activity', 'src.activity'),
    text('module', 'Module', humanise('src.module')),
    text('action', 'Action', humanise('src.action')),
    text(
      'field_name',
      'Field Name',
      "COALESCE(src.change ->> 'fieldName', src.change ->> 'field_name')",
    ),
    text(
      'old_value',
      'Old Value',
      "COALESCE(src.change ->> 'oldValue', src.change ->> 'old_value')",
    ),
    text(
      'new_value',
      'New Value',
      "COALESCE(src.change ->> 'newValue', src.change ->> 'new_value')",
    ),
    text('comment', 'Comment', 'src.comment'),
    text('performed_by', 'Performed By', 'src.performed_by'),
  ],
  source: financeAudit,
  orderBy: 'src.created_at DESC, src.request_id',
  formats: XLSX,
  schedulable: false,
};

export const PAYROLL_AUDIT_REPORT_DEFINITIONS: ReadonlyMap<string, PayrollRunReportDefinition> =
  new Map([[audit.type, audit]]);

export { periodLabel };
