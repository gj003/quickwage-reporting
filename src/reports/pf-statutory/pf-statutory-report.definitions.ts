/**
 * Payroll > Reports > PF Statutory Forms, on the payroll run report engine.
 * Sources:
 *
 * - finalized payroll of the month / financial year (PF shares, gross, LOP
 *   days, LOP reversal arrears), split as EPFO does (see the amounts file);
 * - user_payroll: UAN, PF number, PF joining date, EPS membership, ABRY, the
 *   employee's PF establishment;
 * - the pay group's PF setting (rates, EDLI exemption, establishment), its PF
 *   filing detail and its legal entity's EPFO establishment number;
 * - identity documents (Aadhaar, passport, PAN), family (father / spouse),
 *   bank details, exits (employee_exit_request) and dates of joining.
 *
 * The employee's establishment is the first of: user_payroll's PF
 * establishment, the PF setting's, the PF filing detail's, the legal
 * entity's EPFO establishment number.
 */
import type { PayrollRunFilterKey } from '../payroll-run/dto/payroll-run-report.dto';
import { EcrFileType, PayrollRunTab } from '../payroll-run/dto/payroll-run-report.dto';
import type {
  PayrollRunReportDefinition,
  PayrollRunRow,
  RunPeriod,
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
  EMPLOYEE_NAME,
  EMPLOYEE_NUMBER,
  EMPLOYEE_USER_ID,
  EMPLOYMENT_STATUS,
  JOB_TITLE,
  LOCATION,
  ORG_FILTERS,
  PAYROLL_TYPE,
  SUB_DEPARTMENT,
  TYPE_LABEL,
  date,
  jsonNumber,
  periodIndex,
  text,
} from '../payroll-run/payroll-run-report.definitions';
import type { ReportFormat } from '../report.types';
import { PfStatutoryReportType as T } from './dto/pf-statutory-report.dto';
import {
  EPF_ADMIN_MINIMUM,
  addFigures,
  arrearFigures,
  pfFigures,
  pfMember,
  rowFigures,
  yearToMonth,
  type PfFigures,
} from './pf-statutory-report.amounts';

// --- SQL sources -----------------------------------------------------------------------

/** PF membership, the pay group's PF setting and the establishment of a user in a pay group. */
const pfJoin = (payGroup: string, user: string) => `
LEFT JOIN LATERAL (
  SELECT NULLIF(TRIM(up.uan), '') AS uan, NULLIF(TRIM(up.pf_number), '') AS pf_number,
    up.pf_joining_date, NULLIF(TRIM(up.name_on_pf_account), '') AS name_on_pf_account,
    COALESCE(up.eps_member, false) AS eps_member, COALESCE(up.abry_eligible, false) AS abry_eligible,
    up.monthly_salary, up.annual_salary,
    COALESCE(NULLIF(TRIM(up.pf_establishment_id), ''), NULLIF(TRIM(cs.type_settings ->> 'establishment_id'), ''),
      NULLIF(TRIM(fd.establishment_id), ''), NULLIF(TRIM(l.epfo_establishment_number), '')) AS establishment,
    cs.contribution_rate AS pf_ee_rate, cs.employer_rate AS pf_er_rate,
    LOWER(COALESCE(cs.type_settings ->> 'edli_exempted', '')) = 'true' AS edli_exempted
  FROM (SELECT 1) one
  LEFT JOIN LATERAL (
    SELECT p.* FROM user_payroll p WHERE p.user_id = ${user} AND p.deleted_at IS NULL
    ORDER BY p.updated_at DESC LIMIT 1
  ) up ON TRUE
  LEFT JOIN LATERAL (
    SELECT s.contribution_rate, s.employer_rate, s.type_settings FROM payroll_contribution_setting s
    WHERE s.organization_id = $1::uuid AND s.payroll_pay_group_id::text = ${payGroup}
      AND UPPER(s.contribution_type) IN ('PF', 'EPF') AND s.deleted_at IS NULL AND s.status = 'active'
    ORDER BY s.is_enabled DESC, s.updated_at DESC LIMIT 1
  ) cs ON TRUE
  LEFT JOIN LATERAL (
    SELECT f.establishment_id FROM payroll_statutory_filing_detail f
    WHERE f.organization_id = $1::uuid AND f.payroll_pay_group_id::text = ${payGroup}
      AND UPPER(f.filing_type) IN ('PF', 'EPF') AND f.deleted_at IS NULL
    ORDER BY f.updated_at DESC LIMIT 1
  ) fd ON TRUE
  LEFT JOIN payroll_pay_group g ON g.payroll_pay_group_id::text = ${payGroup} AND g.organization_id = $1::uuid
  LEFT JOIN legal_entity l ON l.legal_entity_id = g.legal_entity_id
) pf ON TRUE`;

/** Identity documents, family, contact and bank details of a user (joinee / exit / Aadhaar forms). */
const personJoin = (user: string) => `
LEFT JOIN LATERAL (
  SELECT COALESCE(NULLIF(TRIM(ad.id_number), ''), NULLIF(TRIM(vd."verificationID"), '')) AS aadhaar_number,
    NULLIF(TRIM(ad.name_on_card), '') AS aadhaar_name, NULLIF(TRIM(ad.enrollment_number), '') AS aadhaar_enrolment,
    NULLIF(TRIM(pp.id_number), '') AS passport_number, pp.date_of_issue AS passport_from,
    pp.date_of_expiry AS passport_till, NULLIF(TRIM(pn.name_on_card), '') AS pan_name,
    COALESCE(fa.name, sp.name, NULLIF(TRIM(ad.parent_spouse_name), ''), NULLIF(TRIM(ui."fatherName"), '')) AS guardian_name,
    CASE WHEN fa.name IS NOT NULL THEN 'F' WHEN sp.name IS NOT NULL THEN 'S'
      WHEN COALESCE(NULLIF(TRIM(ad.parent_spouse_name), ''), NULLIF(TRIM(ui."fatherName"), '')) IS NOT NULL THEN 'F' END AS guardian_relation,
    NULLIF(TRIM(ui.nationality), '') AS nationality, NULLIF(INITCAP(TRIM(ui.marital_status)), '') AS marital_status,
    NULLIF(TRIM(ui.personal_email), '') AS personal_email, ui.education, NULLIF(TRIM(us.phone), '') AS mobile,
    NULLIF(TRIM(bd.account_number), '') AS account_number, NULLIF(TRIM(bd.ifsc_code), '') AS ifsc_code,
    NULLIF(TRIM(bd.name_on_account), '') AS name_on_account
  FROM (SELECT 1) one
  LEFT JOIN user_info ui ON ui.user_id = ${user} AND ui.deleted_at IS NULL
  LEFT JOIN "user" us ON us.user_id = ${user}
  LEFT JOIN LATERAL (SELECT d.* FROM employee_identity_document d WHERE d.user_id = ${user}
    AND d.photo_id_type = 'AADHAAR' AND d.deleted_at IS NULL ORDER BY d.updated_at DESC LIMIT 1) ad ON TRUE
  LEFT JOIN LATERAL (SELECT d.* FROM employee_identity_document d WHERE d.user_id = ${user}
    AND d.photo_id_type = 'PASSPORT' AND d.deleted_at IS NULL ORDER BY d.updated_at DESC LIMIT 1) pp ON TRUE
  LEFT JOIN LATERAL (SELECT d.* FROM employee_identity_document d WHERE d.user_id = ${user}
    AND d.photo_id_type = 'PAN' AND d.deleted_at IS NULL ORDER BY d.updated_at DESC LIMIT 1) pn ON TRUE
  LEFT JOIN LATERAL (SELECT v."verificationID" FROM user_verified_data v WHERE v.user_id = ${user}
    AND v.verification_type = 'AADHAAR_CARD' AND v.deleted_at IS NULL ORDER BY v.updated_at DESC LIMIT 1) vd ON TRUE
  LEFT JOIN LATERAL (SELECT NULLIF(TRIM(f.name), '') AS name FROM user_family f WHERE f.user_id = ${user}
    AND UPPER(f.relation) = 'FATHER' AND f.deleted_at IS NULL ORDER BY f.id LIMIT 1) fa ON TRUE
  LEFT JOIN LATERAL (SELECT NULLIF(TRIM(f.name), '') AS name FROM user_family f WHERE f.user_id = ${user}
    AND UPPER(f.relation) = 'SPOUSE' AND f.deleted_at IS NULL ORDER BY f.id LIMIT 1) sp ON TRUE
  LEFT JOIN LATERAL (SELECT b.* FROM "bank-details" b WHERE b.user_id = ${user} AND b.deleted_at IS NULL
    ORDER BY b.updated_at DESC LIMIT 1) bd ON TRUE
) pr ON TRUE`;

/** Some calculation of the array has a PF share (employee or employer). */
const PF_PAID = (calcs: string) =>
  `EXISTS (SELECT 1 FROM jsonb_array_elements(${calcs}) pc
    WHERE ${jsonNumber("pc #> '{calculation_json,taxAndStat,effective,pf}'")}
      + ${jsonNumber("pc #> '{calculation_json,taxAndStat,effective,pfEmployer}'")} > 0)`;

/** Some calculation of the array pays LOP reversal arrears. */
const HAS_ARREARS = (calcs: string) =>
  `EXISTS (SELECT 1 FROM jsonb_array_elements(${calcs}) pc,
    jsonb_array_elements(CASE WHEN jsonb_typeof(pc -> 'component_breakup') = 'array'
      THEN pc -> 'component_breakup' ELSE '[]'::jsonb END) pl
    WHERE pl ->> 'component_code' ILIKE 'LOP_REVERSAL_%')`;

/** The base rows with PF membership, of the selected establishment, with extra conditions. */
function withPf(
  ctx: RunSourceContext,
  base: string,
  opts: { where?: string[]; person?: boolean } = {},
): string {
  const where = [...(opts.where ?? [])];
  if (ctx.filters.pf_establishment_id)
    where.push(`pf.establishment = ${ctx.bind(ctx.filters.pf_establishment_id)}`);
  return `SELECT b.*, pf.*${opts.person ? ', pr.*' : ''}
FROM (${base}) b${pfJoin('b.pay_group_id', 'b.user_id')}${opts.person ? personJoin('b.user_id') : ''}${
    where.length ? `\nWHERE ${where.join('\n  AND ')}` : ''
  }`;
}

/** Runs of the ECR tab (regular / off-cycle), as a condition on the calculation query. */
export const tabWhere = (ctx: RunSourceContext) =>
  ctx.filters.payroll_tab === PayrollRunTab.REGULAR
    ? `COALESCE(r.run_type, 'REGULAR') <> 'OFF_CYCLE'`
    : ctx.filters.payroll_tab === PayrollRunTab.OFF_CYCLE
      ? `r.run_type = 'OFF_CYCLE'`
      : undefined;

/** One row per employee: the finalized calculations of the months. */
export const perEmployee = (
  ctx: RunSourceContext,
  from: RunPeriod,
  to: RunPeriod,
  extra?: string,
) =>
  `SELECT k.user_id, MAX(k.pay_group_id) AS pay_group_id,
  string_agg(DISTINCT ${TYPE_LABEL('k')}, ', ') AS payroll_type_label,
  jsonb_agg(${CALC_JSON('k')} ORDER BY k.period) AS calcs
FROM (${ctx.calcs({ from: periodIndex(from), to: periodIndex(to) }, extra)}) k
GROUP BY k.user_id`;

/** One row per finalized run of the month (Payroll Type). */
export const perRun = (ctx: RunSourceContext) => {
  const p = ctx.filters.period!;
  return `SELECT k.user_id, k.pay_group_id, k.calc_id, ${TYPE_LABEL('k')} AS payroll_type_label,
  jsonb_build_array(${CALC_JSON('k')}) AS calcs
FROM (${ctx.calcs([periodIndex(p)])}) k`;
};

/** Employees with PF in the month, one row each. */
const monthContributors = (ctx: RunSourceContext, extra: string[] = [], tab = false) => {
  const p = ctx.filters.period!;
  return withPf(ctx, perEmployee(ctx, p, p, tab ? tabWhere(ctx) : undefined), {
    where: [PF_PAID('b.calcs'), ...extra],
  });
};

/** One row per employee and month of the financial year with PF (Form 3A). */
const yearMonths = (ctx: RunSourceContext) => {
  const fy = ctx.filters.financial_year!;
  return withPf(
    ctx,
    `SELECT k.user_id, MAX(k.pay_group_id) AS pay_group_id, k.payroll_year, k.payroll_month,
  jsonb_agg(${CALC_JSON('k')}) AS calcs
FROM (${ctx.calcs({ from: periodIndex(fy.from), to: periodIndex(fy.to) })}) k
GROUP BY k.user_id, k.payroll_year, k.payroll_month`,
    { where: [PF_PAID('b.calcs')] },
  );
};

/** Per employee, the calculations of the previous month (calcs) and the month (calcs_two). */
const twoMonths = (ctx: RunSourceContext) => {
  const p = ctx.filters.period!;
  const current = periodIndex(p);
  const previous = current - 1;
  return withPf(
    ctx,
    `SELECT k.user_id, MAX(k.pay_group_id) AS pay_group_id,
  COALESCE(jsonb_agg(${CALC_JSON('k')}) FILTER (WHERE k.period = ${previous}), '[]'::jsonb) AS calcs,
  COALESCE(jsonb_agg(${CALC_JSON('k')}) FILTER (WHERE k.period = ${current}), '[]'::jsonb) AS calcs_two
FROM (${ctx.calcs([previous, current])}) k
GROUP BY k.user_id`,
    { where: [`(${PF_PAID('b.calcs')} OR ${PF_PAID('b.calcs_two')})`] },
  );
};

const lastDayOf = (p: RunPeriod) =>
  new Date(Date.UTC(p.year, p.month, 0)).toISOString().slice(0, 10);
const firstDayOf = (p: RunPeriod) => `${p.year}-${String(p.month).padStart(2, '0')}-01`;

/** Approved / completed exits whose last working day is in the range, of the pay group. */
const exits = (ctx: RunSourceContext, from: string, to: string) =>
  withPf(
    ctx,
    `SELECT x.employee_id AS user_id, e2.pay_group_id, x.last_working_day AS exit_day,
  x.initiation_reason
FROM (
  SELECT DISTINCT ON (r.employee_id) r.employee_id, r.last_working_day, r.initiation_reason
  FROM employee_exit_request r
  WHERE r.employee_id IN (SELECT cu.user_id FROM "user" cu WHERE cu.company_id = $1::uuid)
    AND r.deleted_at IS NULL AND r.status IN ('APPROVED', 'EXITED')
  ORDER BY r.employee_id, r.updated_at DESC
) x
JOIN e e2 ON e2.user_id = x.employee_id
WHERE x.last_working_day BETWEEN ${ctx.bind(from)}::date AND ${ctx.bind(to)}::date
  AND ${ctx.payGroupMatch('e2.pay_group_id')}`,
    { person: true },
  );

/** Employees of the pay group who joined in the range (date of joining to the fund when set). */
const joinees = (ctx: RunSourceContext, from: string, to: string, fundDate: boolean) =>
  withPf(
    ctx,
    `SELECT e2.user_id, e2.pay_group_id, e2.date_of_joining AS joined_on
FROM e e2
WHERE ${ctx.payGroupMatch('e2.pay_group_id')}`,
    {
      person: true,
      where: [
        `${fundDate ? 'COALESCE(pf.pf_joining_date, b.joined_on)' : 'b.joined_on'} BETWEEN ${ctx.bind(from)}::date AND ${ctx.bind(to)}::date`,
      ],
    },
  );

// --- Columns ---------------------------------------------------------------------------

const money = (key: string, label: string, pick: (f: PfFigures, row: RunRowData) => number) =>
  ({
    key,
    label,
    kind: 'money',
    value: (row: RunRowData) => pick(rowFigures(row), row),
  }) as RunStaticColumn;
const count = (key: string, label: string, pick: (f: PfFigures, row: RunRowData) => number) =>
  ({
    key,
    label,
    kind: 'number',
    value: (row: RunRowData) => pick(rowFigures(row), row),
  }) as RunStaticColumn;
const computed = (key: string, label: string, value: (row: RunRowData) => string | null) =>
  ({ key, label, kind: 'text', value }) as RunStaticColumn;
const serial = (key: string, label: string): RunStaticColumn => ({
  key,
  label,
  kind: 'number',
  sql: `ROW_NUMBER() OVER (ORDER BY ${BY_EMPLOYEE})`,
});
const arrears = (row: RunRowData) => arrearFigures(row.a, pfMember(row.src));
const yesNo = (value: unknown) => (value === true || value === 'true' ? 'Yes' : 'No');

const UAN = text('uan', 'UAN', 'src.uan');
const UAN_NUMBER = text('uan_number', 'UAN Number', 'src.uan');
const PF_NUMBER = text('pf_number', 'PF Number', 'src.pf_number');
const ABRY = computed('abry_eligibility', 'ABRY Eligibility', (row) =>
  yesNo(row.src.abry_eligible),
);
const ORG_SHORT = [
  EMPLOYMENT_STATUS,
  JOB_TITLE,
  DEPARTMENT,
  SUB_DEPARTMENT,
  LOCATION,
  BUSINESS_UNIT,
  COST_CENTER,
];
const ID_ORG = [...EMPLOYEE, PF_NUMBER, ...ORG_SHORT];
/** "Father's/Husband's Name" and the member's name as on the PF account. */
const GUARDIAN = text('father_s_husband_s_name', "Father's/Husband's Name", 'src.guardian_name');
const MEMBER_NAME = text(
  'member_name',
  'Member Name',
  'COALESCE(src.name_on_pf_account, e.employee_name)',
);
const ACCOUNT_NO = text('account_no', 'Account No.', 'COALESCE(src.pf_number, src.uan)');

/** ECR wages and shares: the month's, or the arrears' (Arrear ECR). */
const ecr = (row: RunRowData) =>
  row.filters.ecr_file_type === EcrFileType.ARREAR_ECR ? arrears(row) : rowFigures(row);
const ecrMoney = (key: string, label: string, pick: (f: PfFigures) => number) =>
  ({ key, label, kind: 'money', value: (row: RunRowData) => pick(ecr(row)) }) as RunStaticColumn;

/** Exit reason as EPFO codes it: C (cessation / short service) for resignations and terminations. */
const exitReason = (value: unknown) =>
  value === 'COMPANY_TERMINATION' ? 'Termination' : value ? 'Resignation' : null;

/** Highest qualification in user_info.education (last entry's degree / qualification). */
function qualification(row: RunRowData): string | null {
  const list = Array.isArray(row.src.education) ? (row.src.education as unknown[]) : [];
  for (const entry of [...list].reverse()) {
    if (!entry || typeof entry !== 'object') continue;
    const e = entry as Record<string, unknown>;
    for (const key of ['qualification', 'degree', 'course', 'education'])
      if (typeof e[key] === 'string' && (e[key] as string).trim()) return (e[key] as string).trim();
  }
  return null;
}

const isIndian = (value: unknown) =>
  typeof value !== 'string' || !value.trim() || /^(india|indian|in|ind)$/i.test(value.trim());

// --- Definitions -----------------------------------------------------------------------

const MONTH_PF: PayrollRunFilterKey[] = ['pay_group_ids', 'year', 'month', 'pf_establishment_id'];
const ORG_NO_STATUS = ORG_FILTERS.filter((key) => key !== 'employment_status');
const XLSX_PDF: ReportFormat[] = ['xlsx', 'pdf'];
const PDF_XLSX: ReportFormat[] = ['pdf', 'xlsx'];
const XLSX_TXT: ReportFormat[] = ['xlsx', 'txt'];
const grid = { output: 'view' as const, formats: XLSX_PDF, orderBy: BY_EMPLOYEE };
/** Keka offers these only as a file (no Schedule button). */
const form = {
  output: 'download' as const,
  formats: PDF_XLSX,
  orderBy: BY_EMPLOYEE,
  schedulable: false,
};

/** Form 12A rows: subscriber movement and the month's wages, contributions and charges. */
function form12A(rows: RunRowData[]) {
  const before = rows.map((row) => pfFigures(row.a, pfMember(row.src)));
  const now = rows.map((row) => pfFigures(row.b, pfMember(row.src)));
  const counts = (list: PfFigures[]) => ({
    epf: list.filter((f) => f.contributing).length,
    pension_fund: list.filter((f) => f.eps > 0).length,
    edli: list.filter((f) => f.contributing).length,
  });
  const pick = (test: (prev: PfFigures, cur: PfFigures) => boolean, side: 'prev' | 'cur') =>
    rows.flatMap((_, i) => (test(before[i], now[i]) ? [side === 'prev' ? before[i] : now[i]] : []));
  const total = addFigures(now);
  const anyone = now.some((f) => f.contributing);
  return [
    { subscriber_movement: 'Number of subscribers as per last month', ...counts(before) },
    {
      subscriber_movement: 'Number of new subscribers during the month',
      ...counts(pick((p, c) => !p.contributing && c.contributing, 'cur')),
    },
    {
      subscriber_movement: 'Number of subscribers who left service during the month',
      ...counts(pick((p, c) => p.contributing && !c.contributing, 'prev')),
    },
    { subscriber_movement: 'Net total number of subscribers', ...counts(now) },
    {
      subscriber_movement: 'Wages on which contributions are payable',
      epf: total.epfWages,
      pension_fund: total.epsWages,
      edli: total.edliWages,
    },
    {
      subscriber_movement: 'Contribution: employee share',
      epf: total.employee,
      pension_fund: 0,
      edli: 0,
    },
    {
      subscriber_movement: 'Contribution: employer share',
      epf: total.employerEpf,
      pension_fund: total.eps,
      edli: total.edli,
    },
    {
      subscriber_movement: 'Administrative charges',
      epf: anyone ? Math.max(total.epfAdmin, EPF_ADMIN_MINIMUM) : 0,
      pension_fund: 0,
      edli: total.edliAdmin,
    },
  ];
}

/** Form 6A figures: every month of the financial year up to the selected one. */
const sixA = (row: RunRowData) =>
  addFigures(
    yearToMonth(row.filters.period!).map((p) => pfFigures(row.inMonth(p), pfMember(row.src))),
  );

/** PF Remittance tiles. */
function remittanceTiles(rows: PayrollRunRow[]) {
  const sum = (key: string, list = rows) => list.reduce((s, r) => s + Number(r[key] ?? 0), 0);
  const nonContributing = rows.filter((r) => r.employee_contributing_to_pf === 'No');
  const admin = sum('epf_admin_charge_a_c_2');
  return {
    total_epf_a_c_1: sum('employee_epf_share') + sum('employer_epf_share'),
    total_eps_a_c_10: sum('employer_eps_share'),
    total_edlis_contribution_a_c_21: sum('edlis_charge_er_share_a_c_21'),
    total_epf_admin_charges_a_c_2: admin,
    total_epf_admin_charges_payable_a_c_2:
      rows.length > nonContributing.length ? Math.max(admin, EPF_ADMIN_MINIMUM) : 0,
    non_contributing_employees: nonContributing.length,
    non_contributing_gross: sum('employee_gross_wages', nonContributing),
  };
}

const definitions: PayrollRunReportDefinition[] = [
  {
    ...form,
    type: T.AADHAAR_SUBMISSION,
    title: 'Aadhar (UIDAI) Submission Form',
    description: 'Generate Aadhaar details of current payroll employees.',
    filenameBase: 'pf-aadhaar-submission-form',
    filters: [...MONTH_PF, ...ORG_FILTERS],
    requiredFilters: MONTH_PF,
    columns: [
      serial('sl_no', 'Sl No'),
      PF_NUMBER,
      text('name', 'Name', 'e.employee_name'),
      text('aadhaar_enrolment_no', 'Aadhaar Enrolment No', 'src.aadhaar_enrolment'),
      text('name_as_on_aadhaar_card', 'Name (As on Aadhaar Card)', 'src.aadhaar_name'),
      text('aadhaar_card_number', 'Aadhaar Card Number', 'src.aadhaar_number'),
      text('bank_account_number', 'Bank Account Number', 'src.account_number'),
      text('ifsc_code', 'IFSC Code', 'src.ifsc_code'),
    ],
    source: (ctx) => {
      const p = ctx.filters.period!;
      return withPf(ctx, perEmployee(ctx, p, p), { where: [PF_PAID('b.calcs')], person: true });
    },
  },
  {
    ...grid,
    type: T.ADMIN_CHARGES,
    title: 'PF Admin Charges Report',
    description: 'View monthly PF admin charges information for the selected month.',
    filenameBase: 'pf-admin-charges-report',
    filters: [...MONTH_PF, ...ORG_FILTERS],
    requiredFilters: MONTH_PF,
    columns: [
      ...ID_ORG,
      money('edlis_charge_er_share_a_c_21', 'EDLIS Charge (ER Share A/C 21)', (f) => f.edli),
      {
        ...money('edli_admin_charges_a_c_22', 'EDLI Admin Charges (A/C 22)', (f) => f.edliAdmin),
        hidden: true,
      },
      money('epf_admin_charges_a_c_2', 'EPF Admin Charges (A/C 2)', (f) => f.epfAdmin),
      money('total_admin_charge', 'Total Admin Charge', (f) => f.edli + f.edliAdmin + f.epfAdmin),
      money(
        'arrear_edlis_charge_er_share_a_c_21',
        'Arrear EDLIS Charge (ER Share A/C 21)',
        (_, r) => arrears(r).edli,
      ),
      money(
        'arrear_epf_admin_charges_a_c_2',
        'Arrear EPF Admin Charges (A/C 2)',
        (_, r) => arrears(r).epfAdmin,
      ),
      money('arrear_total_admin_charge', 'Arrear Total Admin Charge', (_, r) => {
        const a = arrears(r);
        return a.edli + a.edliAdmin + a.epfAdmin;
      }),
    ],
    source: (ctx) => monthContributors(ctx),
  },
  {
    ...grid,
    type: T.ARREAR,
    title: 'PF Arrear Report',
    description: 'View monthly PF Arrear Information.',
    filenameBase: 'pf-arrear-report',
    filters: [...MONTH_PF, ...ORG_FILTERS],
    requiredFilters: MONTH_PF,
    columns: [
      ...ID_ORG,
      count('pay_days', 'Pay Days', (_, r) => r.a.lop_reversal_days ?? 0),
      money('employee_pf_share', 'Employee PF Share', (_, r) => arrears(r).employee),
      money('employer_pf_share', 'Employer PF Share', (_, r) => arrears(r).employer),
    ],
    source: (ctx) => monthContributors(ctx, [HAS_ARREARS('b.calcs')]),
  },
  {
    ...form,
    type: T.FORM_6A,
    title: 'PF Contribution card - Form 6A',
    description:
      'Generate PF Form 6A: per member, the financial year to the selected month (wages, EPF and pension contributions).',
    filenameBase: 'pf-form-6a',
    filters: [...MONTH_PF, ...ORG_FILTERS],
    requiredFilters: MONTH_PF,
    columns: [
      serial('sr_no', 'Sr No'),
      text('a_c', 'A/C', 'COALESCE(src.pf_number, src.uan)'),
      text('member_name', 'Member name', 'COALESCE(src.name_on_pf_account, e.employee_name)'),
      money('wages_and_allowances', 'Wages and allowances', (_, r) => sixA(r).epfWages),
      money('worker_epf_contribution', 'Worker EPF contribution', (_, r) => sixA(r).employee),
      money('epf_difference', 'EPF difference', (_, r) => sixA(r).employerEpf),
      money('pension_fund_contribution', 'Pension fund contribution', (_, r) => sixA(r).eps),
      money('ref_of_advance', 'Ref. of advance', () => 0),
      text(
        'higher_voluntary_contribution_rate',
        'Higher voluntary contribution rate',
        'NULL::text',
      ),
      computed('remarks', 'Remarks', (r) => (r.exited ? `Left service on ${r.exited}` : null)),
    ],
    source: (ctx) => {
      const p = ctx.filters.period!;
      const [from] = yearToMonth(p);
      return withPf(ctx, perEmployee(ctx, from, p), { where: [PF_PAID('b.calcs')] });
    },
  },
  {
    ...form,
    type: T.FORM_3A,
    title: 'PF Employee wise contribution - Form 3A',
    description: 'Generate PF Form 3A for selected financial year (one row per member and month).',
    filenameBase: 'pf-form-3a',
    filters: ['pay_group_ids', 'financial_year', 'pf_establishment_id', ...ORG_FILTERS],
    requiredFilters: ['pay_group_ids', 'financial_year', 'pf_establishment_id'],
    orderBy: `${BY_EMPLOYEE}, src.payroll_year, src.payroll_month`,
    columns: [
      EMPLOYEE_NUMBER,
      EMPLOYEE_NAME,
      UAN_NUMBER,
      PF_NUMBER,
      text(
        'month',
        'Month',
        `to_char(make_date(src.payroll_year, src.payroll_month, 1), 'Mon YYYY')`,
      ),
      money('amount_of_wages', 'Amount of wages', (f) => f.epfWages),
      money('member_epf', 'Member EPF', (f) => f.employee),
      money('employer_epf_contribution', 'Employer EPF contribution', (f) => f.employerEpf),
      money('pension_fund_contribution', 'Pension fund contribution', (f) => f.eps),
      money('ref_of_advance', 'Ref. of advance', () => 0),
      count('non_contributory_service_days', 'Non-contributory service days', (f) => f.ncp),
      text('remarks', 'Remarks', 'NULL::text'),
    ],
    source: (ctx) => yearMonths(ctx),
  },
  {
    output: 'view',
    formats: XLSX_TXT,
    schedulable: false,
    orderBy: BY_EMPLOYEE,
    type: T.EXIT_BULK_UPLOAD,
    title: 'PF Exit Employees bulk upload form',
    description: 'View and generate a bulk upload form for exiting employees from EPFO.',
    filenameBase: 'pf-exit-employees-bulk-upload',
    filters: ['date_range', 'pay_group_ids', 'pf_establishment_id', ...ORG_NO_STATUS],
    requiredFilters: ['date_range', 'pay_group_ids'],
    requiredLabels: { date_range: 'Exit Date' },
    columns: [
      UAN_NUMBER,
      date('exit_date', 'Exit Date', 'src.exit_day'),
      computed('exit_reason_code', 'Exit Reason Code', (r) => (r.src.exit_day ? 'C' : null)),
    ],
    source: (ctx) => exits(ctx, ctx.filters.date_from!, ctx.filters.date_to!),
  },
  {
    ...form,
    type: T.FORM_10,
    title: 'PF Exits Statement - Form 10',
    description:
      'Generate PF Exit Statement to submit employee exit report to PF office for the selected month.',
    filenameBase: 'pf-form-10',
    filters: [...MONTH_PF, ...ORG_NO_STATUS],
    requiredFilters: MONTH_PF,
    columns: [
      serial('s_no', 'S. No'),
      ACCOUNT_NO,
      { ...MEMBER_NAME, label: 'Member name' },
      { ...GUARDIAN, label: 'Father’s/Husband’s name' },
      date('date_of_leaving_service', 'Date of leaving service', 'src.exit_day'),
      computed('reason_for_leaving_service', 'Reason for leaving service', (r) =>
        exitReason(r.src.initiation_reason),
      ),
      text('remark', 'Remark', 'NULL::text'),
    ],
    source: (ctx) => {
      const p = ctx.filters.period!;
      return exits(ctx, firstDayOf(p), lastDayOf(p));
    },
  },
  {
    ...form,
    type: T.FORM_5,
    title: 'PF Joinee Statement - Form 5',
    description:
      'Generate PF Joinee statement to submit new joinees report to PF office for the selected month.',
    filenameBase: 'pf-form-5',
    filters: ['country', ...MONTH_PF, ...ORG_NO_STATUS],
    requiredFilters: MONTH_PF,
    columns: [
      serial('sl_no', 'Sl. No'),
      ACCOUNT_NO,
      text(
        'name_of_employee',
        'Name of employee',
        'COALESCE(src.name_on_pf_account, e.employee_name)',
      ),
      { ...GUARDIAN, label: 'Father’s/Husband’s name' },
      date('date_of_birth', 'Date of birth', 'ex.date_of_birth'),
      text('sex', 'Sex', 'ex.gender'),
      date(
        'date_of_joining_the_fund',
        'Date of joining the fund',
        'COALESCE(src.pf_joining_date, src.joined_on)',
      ),
      text('previous_service_period', 'Previous service period', 'NULL::text'),
      text('remark', 'Remark', 'NULL::text'),
    ],
    source: (ctx) => {
      const p = ctx.filters.period!;
      return joinees(ctx, firstDayOf(p), lastDayOf(p), true);
    },
  },
  {
    ...grid,
    formats: ['xlsx', 'pdf', 'txt'],
    type: T.ECR,
    title: 'PF Monthly Electronic Return (ECR)',
    description: 'View and generate PF monthly Electronic Return (ECR) for the selected month.',
    filenameBase: 'pf-ecr',
    filters: [...MONTH_PF, 'ecr_file_type', 'payroll_tab', ...ORG_FILTERS],
    requiredFilters: [...MONTH_PF, 'ecr_file_type'],
    columns: [
      UAN,
      EMPLOYEE_NAME,
      EMPLOYEE_USER_ID,
      ecrMoney('gross_wages', 'Gross Wages', (f) => f.gross),
      ecrMoney('epf_wages', 'EPF Wages', (f) => f.epfWages),
      ecrMoney('eps_wages', 'EPS Wages', (f) => f.epsWages),
      ecrMoney('edli_wages', 'EDLI Wages', (f) => f.edliWages),
      ecrMoney('ee_share_remitted', 'EE Share Remitted', (f) => f.employee),
      ecrMoney('eps_contribution_remitted', 'EPS Contribution Remitted', (f) => f.eps),
      ecrMoney('er_share_remitted', 'ER Share Remitted', (f) => f.employerEpf),
      { key: 'ncp_days', label: 'NCP Days', kind: 'number', value: (r) => ecr(r).ncp },
      ecrMoney('refunds', 'Refunds', () => 0),
    ],
    orderBy: 'src.uan ASC NULLS LAST, e.employee_name ASC NULLS LAST, e.user_id',
    source: (ctx) =>
      monthContributors(
        ctx,
        ctx.filters.ecr_file_type === EcrFileType.ARREAR_ECR ? [HAS_ARREARS('b.calcs')] : [],
        true,
      ),
  },
  {
    ...form,
    type: T.FORM_12A,
    title: 'PF Monthly Statement - Form 12A (Revised)',
    description:
      'Generate monthly employee pension scheme information: subscriber movement, wages, contributions and charges.',
    filenameBase: 'pf-form-12a',
    filters: [...MONTH_PF, ...ORG_FILTERS],
    requiredFilters: MONTH_PF,
    columns: [
      text('subscriber_movement', 'Subscriber movement', 'NULL::text'),
      { key: 'epf', label: 'EPF', kind: 'number' },
      { key: 'pension_fund', label: 'Pension Fund', kind: 'number' },
      { key: 'edli', label: 'EDLI', kind: 'number' },
    ],
    source: (ctx) => twoMonths(ctx),
    summarise: (rows) => form12A(rows),
  },
  {
    output: 'view',
    formats: XLSX_TXT,
    schedulable: false,
    orderBy: BY_EMPLOYEE,
    type: T.JOINEE_BULK_UPLOAD,
    title: 'PF new joinees bulk upload form',
    description: 'View and generate a bulk upload form for adding new joinees into EPFO.',
    filenameBase: 'pf-new-joinees-bulk-upload',
    filters: ['date_range', 'pay_group_ids', 'pf_establishment_id', ...ORG_NO_STATUS],
    requiredFilters: ['date_range', 'pay_group_ids'],
    requiredLabels: { date_range: 'Date Of Joining' },
    columns: [
      UAN_NUMBER,
      text('previous_member_id', 'Previous Member Id', 'NULL::text'),
      MEMBER_NAME,
      date('date_of_birth', 'Date of Birth', 'ex.date_of_birth'),
      date('date_of_joining', 'Date of Joining', 'src.joined_on'),
      text(
        'gender',
        'Gender',
        "CASE ex.gender WHEN 'Male' THEN 'M' WHEN 'Female' THEN 'F' WHEN 'Other' THEN 'T' END",
      ),
      GUARDIAN,
      text('relationship', 'Relationship', 'src.guardian_relation'),
      text('mobile_number', 'Mobile Number', 'src.mobile'),
      text('personal_email_id', 'Personal Email ID', 'src.personal_email'),
      text('nationality', 'Nationality', 'src.nationality'),
      money('wages_on_joining', 'Wages On Joining', (_, r) => {
        const monthly = Number(r.src.monthly_salary);
        if (Number.isFinite(monthly) && monthly > 0) return Math.round(monthly);
        const annual = Number(r.src.annual_salary);
        return Number.isFinite(annual) && annual > 0 ? Math.round(annual / 12) : 0;
      }),
      computed('qualification', 'Qualification', qualification),
      text('marital_status', 'Marital Status', 'src.marital_status'),
      computed('is_international_worker', 'Is International Worker', (r) =>
        isIndian(r.src.nationality) ? 'N' : 'Y',
      ),
      computed('country_of_origin', 'Country of Origin', (r) =>
        isIndian(r.src.nationality) ? 'India' : String(r.src.nationality),
      ),
      text('passport_number', 'Passport Number', 'src.passport_number'),
      date('passport_valid_from', 'Passport Valid From', 'src.passport_from'),
      date('passport_valid_till', 'Passport Valid Till', 'src.passport_till'),
      text('is_physically_handicapped', 'Is Physically Handicapped', 'NULL::text'),
      text('locomotive', 'Locomotive', 'NULL::text'),
      text('hearing', 'Hearing', 'NULL::text'),
      text('visual', 'Visual', 'NULL::text'),
      text('bank_account_number', 'Bank Account Number', 'src.account_number'),
      text('ifsc_code', 'IFSC Code', 'src.ifsc_code'),
      text('name_as_per_bank', 'Name as per Bank', 'src.name_on_account'),
      text('pan', 'PAN', 'ex.pan_number'),
      text('name_as_per_pan', 'Name as per PAN', 'src.pan_name'),
      text('aadhaar_number', 'Aadhaar Number', 'src.aadhaar_number'),
      text('name_as_per_aadhaar', 'Name as per Aadhaar', 'src.aadhaar_name'),
    ],
    source: (ctx) => joinees(ctx, ctx.filters.date_from!, ctx.filters.date_to!, false),
  },
  {
    ...grid,
    type: T.REMITTANCE,
    title: 'PF Remittance Report',
    description: 'View PF remittance report for the selected month.',
    filenameBase: 'pf-remittance-report',
    filters: ['country', ...MONTH_PF, ...ORG_FILTERS],
    requiredFilters: MONTH_PF,
    columns: [
      ...ID_ORG,
      computed('employee_contributing_to_pf', 'Employee Contributing To PF', (r) =>
        rowFigures(r).contributing ? 'Yes' : 'No',
      ),
      ABRY,
      PAYROLL_TYPE,
      money('employee_gross_wages', 'Employee Gross Wages', (f) => f.gross),
      money('employee_epf_wages', 'Employee EPF Wages', (f) => f.epfWages),
      money('employee_epf_share', 'Employee EPF Share', (f) => f.employee),
      money('employer_eps_wages', 'Employer EPS Wages', (f) => f.epsWages),
      money('employer_eps_share', 'Employer EPS Share', (f) => f.eps),
      money('employer_epf_share', 'Employer EPF Share', (f) => f.employerEpf),
      money('epf_admin_charge_a_c_2', 'EPF Admin Charge (A/C 2)', (f) => f.epfAdmin),
      money('edlis_charge_er_share_a_c_21', 'EDLIS Charge (ER Share A/C 21)', (f) => f.edli),
    ],
    orderBy: `${BY_EMPLOYEE}, src.calc_id`,
    source: (ctx) => withPf(ctx, perRun(ctx)),
    tiles: remittanceTiles,
  },
  {
    ...grid,
    type: T.SUMMARY,
    title: 'PF Summary Report',
    description: 'View monthly PF Summary Information.',
    filenameBase: 'pf-summary-report',
    filters: [...MONTH_PF, ...ORG_FILTERS],
    requiredFilters: MONTH_PF,
    columns: [
      ...EMPLOYEE,
      UAN_NUMBER,
      PF_NUMBER,
      ...ORG_SHORT,
      ABRY,
      PAYROLL_TYPE,
      date('pf_date_joined', 'PF Date Joined', 'src.pf_joining_date'),
      count('pay_days', 'Pay Days', (_, r) => r.a.payable_units ?? 0),
      money('employee_pf_share', 'Employee PF Share', (f) => f.employee),
      money('employer_pf_share', 'Employer PF Share', (f) => f.employer),
    ],
    orderBy: `${BY_EMPLOYEE}, src.calc_id`,
    source: (ctx) => withPf(ctx, perRun(ctx), { where: [PF_PAID('b.calcs')] }),
  },
];

export const PF_STATUTORY_REPORT_DEFINITIONS: ReadonlyMap<string, PayrollRunReportDefinition> =
  new Map(definitions.map((definition) => [definition.type, definition]));

/** PF Establishment ID dropdown: the establishments of the company, per pay group. */
export const PF_ESTABLISHMENTS_SQL = `
SELECT DISTINCT x.establishment AS id, x.pay_group_id
FROM (
  SELECT NULLIF(TRIM(p.pf_establishment_id), '') AS establishment, p.payroll_pay_group_id::text AS pay_group_id
  FROM user_payroll p JOIN "user" u ON u.user_id = p.user_id
  WHERE u.company_id = $1::uuid AND u.deleted_at IS NULL AND p.deleted_at IS NULL
  UNION
  SELECT NULLIF(TRIM(s.type_settings ->> 'establishment_id'), ''), s.payroll_pay_group_id::text
  FROM payroll_contribution_setting s
  WHERE s.organization_id = $1::uuid AND UPPER(s.contribution_type) IN ('PF', 'EPF') AND s.deleted_at IS NULL
  UNION
  SELECT NULLIF(TRIM(f.establishment_id), ''), f.payroll_pay_group_id::text
  FROM payroll_statutory_filing_detail f
  WHERE f.organization_id = $1::uuid AND UPPER(f.filing_type) IN ('PF', 'EPF') AND f.deleted_at IS NULL
  UNION
  SELECT NULLIF(TRIM(l.epfo_establishment_number), ''), g.payroll_pay_group_id::text
  FROM payroll_pay_group g JOIN legal_entity l ON l.legal_entity_id = g.legal_entity_id
  WHERE g.organization_id = $1::uuid AND g.deleted_at IS NULL
) x
WHERE x.establishment IS NOT NULL
ORDER BY 1, 2`;
