/**
 * Payroll > Reports > Statutory Contribution Reports (GCC), on the payroll run
 * report engine. Sources:
 *
 * - DEWS (DIFC Employee Workplace Savings): the DEWS_EMPLOYER / DEWS_EMPLOYEE
 *   salary component lines of the finalized payslips of the month (HRMS's
 *   "DEWS Employer" system component), for employees with DEWS lines or
 *   user_payroll.dews_covered. Contribution percent = contribution / Basic.
 *   Employer ID is the pay group's DEWS filing detail; Member Type 1
 *   (employee) and the due date (1st of the month) are as Keka shows them.
 * - Social insurance (GOSI, SIO, PASI, PIFSS, GPSSA, ...): pay groups with an
 *   enabled SOCIAL_INSURANCE contribution setting. HRMS payroll does not
 *   calculate social insurance, so the shares are the payslip's social
 *   insurance lines when present (…_EMPLOYEE / …_EMPLOYER), else the
 *   setting's employee / employer rate on its wage base component (Basic,
 *   Basic + DA, ...; gross when unset), capped at the wage limit.
 * - Identity documents (employee_identity_document): national ID (Emirates
 *   ID, civil ID, Iqama, QID, CPR), passport, visa and social insurance
 *   number; addresses from hrms_address (USER).
 */
import type { PayrollRunFilterKey } from '../payroll-run/dto/payroll-run-report.dto';
import type {
  PayrollRunReportDefinition,
  RunRowData,
  RunSourceContext,
  RunStaticColumn,
} from '../payroll-run/dto/payroll-run-report-definition.dto';
import {
  BUSINESS_UNIT,
  BY_EMPLOYEE,
  COST_CENTER,
  DEPARTMENT,
  EMPLOYEE,
  EMPLOYMENT_STATUS,
  JOB_TITLE,
  LOCATION,
  SUB_DEPARTMENT,
  date,
  money,
  text,
} from '../payroll-run/payroll-run-report.definitions';
import { normaliseCode } from '../payroll/payroll-report.query';
import { perEmployee } from '../pf-statutory/pf-statutory-report.definitions';
import type { ReportFormat } from '../report.types';
import { GccStatutoryReportType as T } from './dto/gcc-statutory-report.dto';

// --- Payslip lines ---------------------------------------------------------------------

const num = (v: unknown) => {
  const n = Number(v);
  return v === null || v === undefined || v === '' || !Number.isFinite(n) ? 0 : n;
};

/** Sum of the payslip lines (of every calculation of the row) whose code or name matches. */
export function lineSum(row: RunRowData, match: (code: string) => boolean): number {
  const calcs = Array.isArray(row.src.calcs) ? (row.src.calcs as Record<string, unknown>[]) : [];
  let total = 0;
  for (const calc of calcs) {
    const lines = Array.isArray(calc?.component_breakup)
      ? (calc.component_breakup as Record<string, unknown>[])
      : [];
    for (const line of lines) {
      const codes = [normaliseCode(line?.component_code), normaliseCode(line?.component_name)];
      if (codes.some((code) => code && match(code)))
        total += num(line.prorated_amount ?? line.amount);
    }
  }
  return total;
}

const BASIC = (code: string) => code === 'BASIC' || code === 'BASIC_SALARY';
const DEWS_EMPLOYER = (code: string) => code === 'DEWS_EMPLOYER';
const DEWS_EMPLOYEE = (code: string) => code === 'DEWS_EMPLOYEE';

/** Share of Basic in percent (null without Basic). */
const percentOfBasic = (row: RunRowData, amount: number) => {
  const basic = lineSum(row, BASIC);
  return basic > 0 ? Math.round((amount / basic) * 10000) / 100 : null;
};

const SI_SCHEMES = 'SOCIAL_INSURANCE|SI|GOSI|PASI|SIO|PIFSS|GPSSA|SSO';
const SI_EMPLOYEE = new RegExp(`^(${SI_SCHEMES})_(EMPLOYEE|EE)(_SHARE)?$`);
const SI_EMPLOYER = new RegExp(`^(${SI_SCHEMES})_(EMPLOYER|ER)(_SHARE)?$`);

/** Wage base component codes of a setting ("BASIC_DA" is Basic plus DA). */
const wageCodes = (base: string) =>
  base === 'BASIC_DA'
    ? ['BASIC', 'BASIC_SALARY', 'DA', 'DEARNESS_ALLOWANCE']
    : base
        .split(/[,+]/)
        .map((code) => normaliseCode(code))
        .filter(Boolean);

/** Social insurance wage of the month: the setting's wage base (else gross), capped. */
function insuredWage(row: RunRowData): number {
  const base = normaliseCode(row.src.si_wage_base);
  const codes = base ? wageCodes(base) : [];
  const wage = codes.length ? lineSum(row, (code) => codes.includes(code)) : row.a.gross_a;
  const limit = num(row.src.si_wage_limit);
  return limit > 0 ? Math.min(wage, limit) : wage;
}

/** A social insurance share: the payslip lines, else the setting's rate on the insured wage. */
const siShare = (row: RunRowData, line: RegExp, rate: unknown) => {
  const paid = lineSum(row, (code) => line.test(code));
  return paid || (insuredWage(row) * num(rate)) / 100;
};

// --- SQL sources -----------------------------------------------------------------------

/** Latest identity document of the given types (photo_id_type normalised). */
const idDoc = (user: string, types: string[]) =>
  `(SELECT NULLIF(TRIM(d.id_number), '') FROM employee_identity_document d
    WHERE d.user_id = ${user} AND d.deleted_at IS NULL
      AND UPPER(REGEXP_REPLACE(TRIM(d.photo_id_type), '[^A-Za-z0-9]+', '_', 'g')) IN (${types
        .map((t) => `'${t}'`)
        .join(', ')})
    ORDER BY d.updated_at DESC LIMIT 1)`;

const NATIONAL_ID = [
  'EMIRATES_ID',
  'NATIONAL_ID',
  'CIVIL_ID',
  'IQAMA',
  'QID',
  'QATAR_ID',
  'CPR',
  'RESIDENT_ID',
];
const VISA = ['VISA', 'RESIDENCE_VISA', 'RESIDENT_VISA', 'WORK_VISA', 'WORK_PERMIT'];
const INSURANCE = [
  'SOCIAL_INSURANCE',
  'SOCIAL_INSURANCE_NUMBER',
  'SOCIAL_SECURITY',
  'GOSI',
  'PASI',
  'SIO',
  'PIFSS',
  'GPSSA',
];

/** Name parts, contact, address and identity numbers of a user (`pr`). */
const personJoin = (user: string) => `
LEFT JOIN LATERAL (
  SELECT NULLIF(TRIM(ui.first_name), '') AS first_name, NULLIF(TRIM(ui.middle_name), '') AS middle_name,
    NULLIF(TRIM(ui.last_name), '') AS last_name, NULLIF(TRIM(ui.nationality), '') AS nationality,
    NULLIF(TRIM(us.email), '') AS email, NULLIF(TRIM(ui.personal_email), '') AS personal_email,
    COALESCE(NULLIF(TRIM(us.phone), ''), NULLIF(TRIM(ui.work_number), '')) AS phone,
    NULLIF(TRIM(ad.line_1), '') AS address_1, NULLIF(TRIM(ad.line_2), '') AS address_2,
    NULLIF(TRIM(ad.state), '') AS address_3, NULLIF(TRIM(ad.city), '') AS city,
    NULLIF(TRIM(ad.country), '') AS country,
    ${idDoc(user, NATIONAL_ID)} AS national_id,
    ${idDoc(user, ['PASSPORT'])} AS passport_number,
    ${idDoc(user, VISA)} AS visa_number,
    ${idDoc(user, INSURANCE)} AS insurance_number
  FROM (SELECT 1) one
  LEFT JOIN user_info ui ON ui.user_id = ${user} AND ui.deleted_at IS NULL
  LEFT JOIN "user" us ON us.user_id = ${user}
  LEFT JOIN LATERAL (
    SELECT a.* FROM hrms_address a WHERE a.user_id = ${user} AND a.deleted_at IS NULL
      AND COALESCE(a.address_type::text, 'USER') = 'USER'
    ORDER BY a.is_default DESC NULLS LAST, a.updated_at DESC LIMIT 1
  ) ad ON TRUE
) pr ON TRUE`;

/** Employees with a DEWS line in the month, or DEWS covered with a payslip. */
const dewsMembers = (ctx: RunSourceContext) => {
  const p = ctx.filters.period!;
  const due = `${p.year}-${String(p.month).padStart(2, '0')}-01`;
  return `SELECT b.*, pr.*, up.dews_covered, fd.employer_id, xr.exit_reason,
  ${ctx.bind(due)}::date AS due_date
FROM (${perEmployee(ctx, p, p)}) b
LEFT JOIN LATERAL (
  SELECT u.dews_covered FROM user_payroll u WHERE u.user_id = b.user_id AND u.deleted_at IS NULL
  ORDER BY u.updated_at DESC LIMIT 1
) up ON TRUE
LEFT JOIN LATERAL (
  SELECT COALESCE(NULLIF(TRIM(f.registration_number), ''), NULLIF(TRIM(f.establishment_id), '')) AS employer_id
  FROM payroll_statutory_filing_detail f
  WHERE f.organization_id = $1::uuid AND f.payroll_pay_group_id::text = b.pay_group_id
    AND UPPER(f.filing_type) = 'DEWS' AND f.deleted_at IS NULL
  ORDER BY f.updated_at DESC LIMIT 1
) fd ON TRUE
LEFT JOIN LATERAL (
  SELECT NULLIF(TRIM(x.reason), '') AS exit_reason FROM employee_exit_request x
  WHERE x.employee_id = b.user_id AND x.deleted_at IS NULL AND x.status IN ('APPROVED', 'EXITED')
  ORDER BY x.updated_at DESC LIMIT 1
) xr ON TRUE${personJoin('b.user_id')}
WHERE COALESCE(up.dews_covered, FALSE)
  OR EXISTS (SELECT 1 FROM jsonb_array_elements(b.calcs) c,
    jsonb_array_elements(CASE WHEN jsonb_typeof(c -> 'component_breakup') = 'array'
      THEN c -> 'component_breakup' ELSE '[]'::jsonb END) l
    WHERE UPPER(REGEXP_REPLACE(COALESCE(l ->> 'component_code', l ->> 'component_name', ''),
      '[^A-Za-z0-9]+', '_', 'g')) IN ('DEWS_EMPLOYER', 'DEWS_EMPLOYEE'))`;
};

/** Employees of pay groups with an enabled social insurance setting, with their rates. */
const insuredEmployees = (ctx: RunSourceContext) => {
  const p = ctx.filters.period!;
  return `SELECT b.*, pr.insurance_number, pr.national_id, si.contribution_rate AS si_rate,
  si.employer_rate AS si_employer_rate, si.wage_base_component AS si_wage_base,
  si.wage_limit_amount AS si_wage_limit
FROM (${perEmployee(ctx, p, p)}) b
JOIN LATERAL (
  SELECT s.* FROM payroll_contribution_setting s
  WHERE s.organization_id = $1::uuid AND s.payroll_pay_group_id::text = b.pay_group_id
    AND UPPER(s.contribution_type) = 'SOCIAL_INSURANCE' AND s.deleted_at IS NULL AND s.is_enabled
  ORDER BY s.updated_at DESC LIMIT 1
) si ON TRUE${personJoin('b.user_id')}`;
};

// --- Definitions -----------------------------------------------------------------------

const MONTH: PayrollRunFilterKey[] = ['pay_group_ids', 'year', 'month'];
const FILTERS: PayrollRunFilterKey[] = [
  ...MONTH,
  'employment_status',
  'job_title_ids',
  'cost_center_ids',
  'business_unit_ids',
  'department_ids',
  'location_ids',
  'search',
  'column_filters',
];
const XLSX: ReportFormat[] = ['xlsx'];
const ORG: RunStaticColumn[] = [
  EMPLOYMENT_STATUS,
  JOB_TITLE,
  DEPARTMENT,
  SUB_DEPARTMENT,
  LOCATION,
  BUSINESS_UNIT,
  COST_CENTER,
];

const percent = (
  key: string,
  label: string,
  value: (row: RunRowData) => number | null,
): RunStaticColumn => ({ key, label, kind: 'percent', value });

const dewsEmployer = (row: RunRowData) => lineSum(row, DEWS_EMPLOYER);
const dewsEmployee = (row: RunRowData) => lineSum(row, DEWS_EMPLOYEE);

const definitions: PayrollRunReportDefinition[] = [
  {
    output: 'view',
    formats: XLSX,
    // Keka offers no email / schedule menu on this report.
    schedulable: false,
    type: T.DEWS_CONTRIBUTION,
    title: 'DEWS Contribution Report',
    description: 'View monthly contribution of employees for the selected month.',
    filenameBase: 'dews-contribution-report',
    filters: FILTERS,
    requiredFilters: MONTH,
    orderBy: BY_EMPLOYEE,
    columns: [
      text('employer_id', 'Employer ID', 'src.employer_id'),
      text('member_type', 'Member Type', "'1'"),
      date('contribution_due_date', 'Contribution Due Date', 'src.due_date'),
      text('title', 'Title', "CASE ex.gender WHEN 'Male' THEN 'Mr' WHEN 'Female' THEN 'Ms' END"),
      text('first_name', 'First Name', 'src.first_name'),
      text('middle_name', 'Middle Name', 'src.middle_name'),
      text('sur_name', 'Sur Name', 'src.last_name'),
      text('employee_id', 'Employee ID', 'e.employee_number'),
      date('birth_date', 'Birth Date', 'ex.date_of_birth'),
      text('gender', 'Gender', 'ex.gender'),
      text('national_id_number_1', 'National ID Number 1', 'src.national_id'),
      text('national_id_number_2', 'National ID Number 2', 'src.passport_number'),
      text('address_1', 'Address 1', 'src.address_1'),
      text('address_2', 'Address 2', 'src.address_2'),
      text('address_3', 'Address 3', 'src.address_3'),
      text('city', 'City', 'src.city'),
      text('country_of_residence', 'Country of Residence', 'src.country'),
      text('nationality', 'Nationality', 'src.nationality'),
      text('email_address', 'Email Address', 'src.email'),
      text('secondary_email_address', 'Secondary Email Address', 'src.personal_email'),
      text('phone_number', 'Phone Number', 'src.phone'),
      text('visa_number', 'Visa Number', 'src.visa_number'),
      date('employment_start_date', 'Employment Start Date', 'e.date_of_joining'),
      date('exit_date', 'Exit Date', 'ex.exit_date'),
      text('exit_reason_code', 'Exit Reason Code', 'src.exit_reason'),
      // Salary in USD needs an exchange rate HRMS does not keep.
      { key: 'usd_salary', label: 'USD Salary', kind: 'money', sql: 'NULL::numeric' },
      money('employer_contribution_amount', 'Employer Contribution Amount', dewsEmployer),
      money('employee_contribution_amount', 'Employee Contribution Amount', dewsEmployee),
      // End-of-service accrued before joining DEWS is not recorded in HRMS.
      { key: 'previous_accrued', label: 'Previous Accrued', kind: 'money', sql: 'NULL::numeric' },
      percent('employer_contribution_percent', 'Employer Contribution Percent', (r) =>
        percentOfBasic(r, dewsEmployer(r)),
      ),
      percent('employee_contribution_percent', 'Employee Contribution Percent', (r) =>
        percentOfBasic(r, dewsEmployee(r)),
      ),
      text('payroll_name', 'Payroll Name', 'COALESCE(rpg.pay_group_name, e.pay_group)'),
      ...ORG,
    ],
    source: (ctx) => dewsMembers(ctx),
  },
  {
    output: 'view',
    formats: XLSX,
    // Keka offers no email / schedule menu on this report.
    schedulable: false,
    type: T.MONTHLY_CONTRIBUTION,
    title: 'Monthly Contribution Report',
    description: 'View monthly contribution of employees for the selected month.',
    filenameBase: 'monthly-social-insurance-report',
    filters: FILTERS,
    requiredFilters: MONTH,
    orderBy: BY_EMPLOYEE,
    columns: [
      ...EMPLOYEE,
      ...ORG,
      text(
        'insurance_number',
        'Insurance Number',
        'COALESCE(src.insurance_number, src.national_id)',
      ),
      money('employee_share', 'Employee Share', (r) => siShare(r, SI_EMPLOYEE, r.src.si_rate)),
      money('employer_share', 'Employer Share', (r) =>
        siShare(r, SI_EMPLOYER, r.src.si_employer_rate),
      ),
    ],
    source: (ctx) => insuredEmployees(ctx),
    totals: { employee_share: 'employee_share', employer_share: 'employer_share' },
  },
];

export const GCC_STATUTORY_REPORT_DEFINITIONS: ReadonlyMap<string, PayrollRunReportDefinition> =
  new Map(definitions.map((definition) => [definition.type, definition]));
