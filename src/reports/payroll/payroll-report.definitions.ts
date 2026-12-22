/**
 * The payroll reports (Payroll > Reports > Payroll Reports). Columns are
 * listed in Keka's default order; `{ dynamic }` slots take the company's
 * salary components and bonus types. Each `source` is static SQL with `$1`
 * the company id and `$2` the report time zone; every filter value is bound
 * by the query builder.
 */
import { NotFoundException } from '@nestjs/common';
import { PayrollReportType, type PayrollReportFilterKey } from './dto/payroll-report.dto';
import type {
  PayrollReportDefinition,
  PayrollStaticColumn,
  UnavailablePayrollReport,
} from './dto/payroll-report-definition.dto';

export const NOT_AVAILABLE = 'Not Available';

const col = (
  key: string,
  label: string,
  kind: PayrollStaticColumn['kind'],
  sql: string,
  extra: Partial<PayrollStaticColumn> = {},
): PayrollStaticColumn => ({ key, label, kind, sql, ...extra });

const na = (key: string, label: string): PayrollStaticColumn =>
  col(key, label, 'text', 'NULL::text', { fallback: NOT_AVAILABLE });

/** Today in the report time zone ($2). */
export const TODAY_SQL = '(now() AT TIME ZONE $2::text)::date';
/** 1 April of the financial year containing today (India: April to March). */
const FY_START_SQL = `make_date(EXTRACT(YEAR FROM ${TODAY_SQL})::int - CASE WHEN EXTRACT(MONTH FROM ${TODAY_SQL}) < 4 THEN 1 ELSE 0 END, 4, 1)`;

/** "Annual", "Piece/Units" -> ANNUAL, PIECE_UNITS (the remuneration_type filter values). */
export const normaliseRemuneration = (sql: string) =>
  `UPPER(TRIM(BOTH '_' FROM REGEXP_REPLACE(TRIM(${sql}), '[^A-Za-z]+', '_', 'g')))`;

/** Company users, to restrict per-user lookups on tables without company_id. */
const COMPANY_USERS = `SELECT cu.user_id FROM "user" cu WHERE cu.company_id = $1::uuid`;

// --- Shared column building blocks --------------------------------------------------

const EMPLOYEE_NUMBER = col('employee_number', 'Employee Number', 'text', 'e.employee_number');
const EMPLOYEE_NAME = col('employee_name', 'Employee Name', 'text', 'e.employee_name');
const EMPLOYEE_USER_ID = col('employee_user_id', 'Employee User Id', 'text', 'e.user_id::text', {
  detailOf: 'employee_name',
});
const DATE_OF_JOINING = col('date_of_joining', 'Date of Joining', 'date', 'e.date_of_joining');
const payGroup = (sql = 'e.pay_group', extra: Partial<PayrollStaticColumn> = {}) =>
  col('pay_group', 'Pay Group', 'text', sql, { fallback: NOT_AVAILABLE, ...extra });
const EMPLOYMENT_STATUS = col(
  'employment_status',
  'Employment Status',
  'text',
  `CASE e.employment_bucket WHEN 'RELIEVED' THEN 'Relieved' ELSE 'Working' END`,
);
const WORKER_TYPE = col('worker_type', 'Worker Type', 'text', 'e.worker_type', {
  fallback: NOT_AVAILABLE,
});
const JOB_TITLE = col('job_title', 'Job Title', 'text', 'e.job_title', { fallback: NOT_AVAILABLE });
const DEPARTMENT = col('department', 'Department', 'text', 'e.department', {
  fallback: NOT_AVAILABLE,
});
/** HRMS has no sub-departments; Keka shows "Not Available" when there is none. */
const SUB_DEPARTMENT = na('sub_department', 'Sub Department');
const LOCATION = col('location', 'Location', 'text', 'e.location', { fallback: NOT_AVAILABLE });
const BUSINESS_UNIT = col('business_unit', 'Business Unit', 'text', 'e.business_unit', {
  fallback: NOT_AVAILABLE,
});
const COST_CENTER = col('cost_center', 'Cost Center', 'text', 'e.cost_center', {
  fallback: NOT_AVAILABLE,
});

/** Pay Group … Cost Center, as on most payroll reports. */
const orgColumns = (payGroupColumn = payGroup()) => [
  payGroupColumn,
  EMPLOYMENT_STATUS,
  WORKER_TYPE,
  JOB_TITLE,
  DEPARTMENT,
  SUB_DEPARTMENT,
  LOCATION,
  BUSINESS_UNIT,
  COST_CENTER,
];

const EMPLOYEE = [EMPLOYEE_NUMBER, EMPLOYEE_NAME, EMPLOYEE_USER_ID];

const money = (key: string, label: string, sql: string, extra: Partial<PayrollStaticColumn> = {}) =>
  col(key, label, 'money', sql, extra);

const yesNo = (sql: string) => `CASE WHEN ${sql} IS TRUE THEN 'Yes' ELSE 'No' END`;

const EARNINGS = { dynamic: 'earnings' } as const;
const OTHER_COMPONENTS = { dynamic: 'other_components' } as const;
const BONUS_TYPES = { dynamic: 'bonus_types' } as const;

// --- Sources ------------------------------------------------------------------------

/** Active, not rejected salary revisions of the company. */
const REVISION_WHERE = `r.company_id = $1::uuid AND r.deleted_at IS NULL AND r.status = 'active'
    AND COALESCE(r.approval_status, '') <> 'REJECTED'`;

/**
 * One row per employee with their current salary revision (as in HRMS: the
 * latest active revision effective on or before today), bonuses due this
 * financial year and active perks. Employees with neither a pay group nor a
 * revision are dropped by the definitions' `where`.
 */
const CURRENT_SALARY_SOURCE = `SELECT u.user_id,
  cr.employee_salary_revision_id AS revision_id,
  cr.regular_salary,
  cr.salary_breakup,
  cr.remuneration_type,
  cr.effective_from,
  cr.updated_at AS revision_updated_at,
  st.structure_name,
  bo.bonuses,
  bo.total_bonus,
  pk.total_perk
FROM "user" u
LEFT JOIN (
  SELECT DISTINCT ON (r.user_id) r.user_id, r.employee_salary_revision_id, r.regular_salary,
    r.salary_breakup, r.remuneration_type, r.effective_from, r.updated_at, r.payroll_salary_structure_id
  FROM employee_salary_revision r
  WHERE ${REVISION_WHERE} AND r.effective_from <= ${TODAY_SQL}
  ORDER BY r.user_id, r.effective_from DESC, r.created_at DESC
) cr ON cr.user_id = u.user_id
LEFT JOIN (
  SELECT DISTINCT ON (p.user_id) p.user_id, p.payroll_salary_structure_id
  FROM user_payroll p
  WHERE p.user_id IN (${COMPANY_USERS}) AND p.deleted_at IS NULL
  ORDER BY p.user_id, p.updated_at DESC
) ups ON ups.user_id = u.user_id
LEFT JOIN payroll_salary_structure st
  ON st.payroll_salary_structure_id = COALESCE(cr.payroll_salary_structure_id, ups.payroll_salary_structure_id)
LEFT JOIN (
  SELECT bt.user_id, jsonb_object_agg(bt.bonus_type, bt.amount) AS bonuses, SUM(bt.amount) AS total_bonus
  FROM (
    SELECT b.user_id, b.bonus_type, SUM(b.bonus_amount) AS amount
    FROM employee_bonus b
    WHERE b.company_id = $1::uuid AND b.deleted_at IS NULL AND b.status = 'active'
      AND UPPER(COALESCE(b.payment_status, '')) NOT IN ('CANCELLED', 'REJECTED')
      AND (b.payout_due_on IS NULL
        OR b.payout_due_on BETWEEN ${FY_START_SQL} AND (${FY_START_SQL} + INTERVAL '1 year - 1 day')::date)
    GROUP BY b.user_id, b.bonus_type
  ) bt
  GROUP BY bt.user_id
) bo ON bo.user_id = u.user_id
LEFT JOIN (
  SELECT p.user_id, SUM(p.amount) AS total_perk
  FROM employee_perk p
  WHERE p.company_id = $1::uuid AND p.deleted_at IS NULL AND p.status = 'active'
    AND (p.effective_from IS NULL OR p.effective_from <= ${TODAY_SQL})
  GROUP BY p.user_id
) pk ON pk.user_id = u.user_id
WHERE u.company_id = $1::uuid AND u.deleted_at IS NULL`;

/** Employees on payroll: a pay group or a salary revision. */
const ON_PAYROLL = '(e.pay_group_id IS NOT NULL OR src.revision_id IS NOT NULL)';
const CURRENT_REMUNERATION = normaliseRemuneration(
  "COALESCE(NULLIF(TRIM(src.remuneration_type), ''), e.remuneration_type)",
);
const CURRENT_REMUNERATION_LABEL = col(
  'remuneration_type',
  'Remuneration Type',
  'text',
  "COALESCE(NULLIF(TRIM(src.remuneration_type), ''), e.remuneration_type)",
  { fallback: NOT_AVAILABLE },
);
const REGULAR_SALARY_SQL = 'COALESCE(src.regular_salary, e.annual_salary)';
const REVISION_EFFECTIVE_FROM = col(
  'revision_effective_from',
  'Revision Effective From',
  'date',
  'COALESCE(src.effective_from, e.payroll_effective_from)',
);
const LAST_UPDATED_ON = col(
  'last_updated_on',
  'Last Updated on',
  'date',
  `(GREATEST(src.revision_updated_at, e.payroll_updated_at) AT TIME ZONE $2::text)::date`,
);
const TOTAL = money('total', 'Total', 'NULL::numeric', {
  computed: 'earnings_total',
  scaled: true,
});

/** All of the company's (not rejected, active) revisions, numbered per employee. */
const REVISIONS_SOURCE = `SELECT r.user_id,
  r.employee_salary_revision_id AS revision_id,
  r.effective_from,
  r.created_at,
  r.regular_salary,
  r.bonus_amount,
  r.salary_breakup,
  r.remuneration_type,
  r.payroll_pay_group_id::text AS revision_pay_group_id,
  COALESCE(pg.pay_group_name, NULLIF(TRIM(r.pay_group), '')) AS revision_pay_group,
  ROW_NUMBER() OVER w AS version,
  LAG(r.regular_salary) OVER w AS previous_regular_salary,
  LAG(r.bonus_amount) OVER w AS previous_bonus_amount,
  LAG(r.employee_salary_revision_id) OVER w AS previous_revision_id,
  NULLIF(TRIM(CONCAT_WS(' ', cbi.first_name, cbi.last_name)), '') AS revised_by
FROM employee_salary_revision r
LEFT JOIN payroll_pay_group pg ON pg.payroll_pay_group_id = r.payroll_pay_group_id AND pg.deleted_at IS NULL
LEFT JOIN user_info cbi ON cbi.user_id = r.created_by AND cbi.deleted_at IS NULL
WHERE ${REVISION_WHERE}
WINDOW w AS (PARTITION BY r.user_id ORDER BY r.effective_from, r.created_at, r.employee_salary_revision_id)`;

const REVISION_PAY_GROUP = 'COALESCE(src.revision_pay_group_id, e.pay_group_id)';
const REVISION_PAY_GROUP_COLUMN = payGroup('COALESCE(src.revision_pay_group, e.pay_group)');

const BONUS_SOURCE = `SELECT b.user_id,
  b.employee_bonus_id,
  b.bonus_type,
  b.bonus_amount,
  b.payout_due_on,
  b.paid_on,
  NULLIF(TRIM(b.note), '') AS note,
  b.payment_status,
  b.payroll_pay_group_id::text AS bonus_pay_group_id,
  pg.pay_group_name AS bonus_pay_group,
  pr.run_type
FROM employee_bonus b
LEFT JOIN payroll_pay_group pg ON pg.payroll_pay_group_id = b.payroll_pay_group_id AND pg.deleted_at IS NULL
LEFT JOIN payroll_run pr ON pr.payroll_run_id = b.payroll_run_id
WHERE b.company_id = $1::uuid AND b.deleted_at IS NULL AND b.status = 'active'`;

/** Latest row per user of a per-user table without company_id. */
const latestPerUser = (table: string, alias: string, extraWhere = '') => `(
  SELECT DISTINCT ON (t.user_id) t.*
  FROM ${table} t
  WHERE t.user_id IN (${COMPANY_USERS}) AND t.deleted_at IS NULL${extraWhere}
  ORDER BY t.user_id, t.updated_at DESC
) ${alias} ON ${alias}.user_id = u.user_id`;

/** First non-empty text among JSON keys of `doc`. */
const jsonText = (doc: string, keys: string[]) =>
  `COALESCE(${keys.map((key) => `NULLIF(TRIM(${doc} ->> '${key}'), '')`).join(', ')})`;

/** Address on Aadhaar: text, or the parts of an address object joined. */
const ADDRESS_SQL = `CASE jsonb_typeof(src.aadhaar_data -> 'address')
  WHEN 'string' THEN NULLIF(TRIM(src.aadhaar_data ->> 'address'), '')
  WHEN 'object' THEN (SELECT NULLIF(string_agg(NULLIF(TRIM(a.value), ''), ', '), '')
                      FROM jsonb_each_text(src.aadhaar_data -> 'address') a)
  END`;

/**
 * Bank, PAN / Aadhaar (user_verified_data: the id and the provider's verified
 * payload) and PF / ESI / PT details per employee.
 */
const FINANCIAL_SOURCE = `SELECT u.user_id,
  bd.payment_mode,
  bd.bank_name,
  bd.account_number,
  bd.name_on_account,
  bd.ifsc_code,
  pan."verificationID" AS pan_number,
  pan."verifiedData" AS pan_data,
  aad."verificationID" AS aadhaar_number,
  aad."verifiedData" AS aadhaar_data,
  st.abry_eligible,
  st.pf_details_available,
  st.pf_number,
  st.pf_joining_date,
  st.name_on_pf_account,
  st.uan,
  st.esi_eligible,
  st.esi_number,
  st.pt_state,
  st.pt_registered_location
FROM "user" u
LEFT JOIN ${latestPerUser('"bank-details"', 'bd')}
LEFT JOIN ${latestPerUser('user_verified_data', 'pan', " AND t.verification_type = 'PAN_CARD'")}
LEFT JOIN ${latestPerUser('user_verified_data', 'aad', " AND t.verification_type = 'AADHAAR_CARD'")}
LEFT JOIN ${latestPerUser('user_payroll', 'st')}
WHERE u.company_id = $1::uuid AND u.deleted_at IS NULL`;

/** "bank_transfer" -> "Bank Transfer". */
const PAYMENT_MODE_SQL = "INITCAP(REPLACE(NULLIF(TRIM(src.payment_mode), ''), '_', ' '))";

/** Aadhaar is shown masked (last 4 digits), as the Aadhaar regulations require. */
const MASKED_AADHAAR_SQL = `CASE WHEN LENGTH(REGEXP_REPLACE(COALESCE(src.aadhaar_number, ''), '\\D', '', 'g')) >= 4
  THEN 'XXXX XXXX ' || RIGHT(REGEXP_REPLACE(src.aadhaar_number, '\\D', '', 'g'), 4) END`;

const BANK_SOURCE = `SELECT bd.user_id, bd.payment_mode, bd.bank_name, bd.account_number, bd.name_on_account, bd.ifsc_code
FROM (
  SELECT DISTINCT ON (b.user_id) b.*
  FROM "bank-details" b
  WHERE b.user_id IN (${COMPANY_USERS}) AND b.deleted_at IS NULL
  ORDER BY b.user_id, b.updated_at DESC
) bd`;

const PERK_SOURCE = `SELECT p.user_id, p.employee_perk_id, p.perk_type, p.amount, p.effective_from
FROM employee_perk p
WHERE p.company_id = $1::uuid AND p.deleted_at IS NULL AND p.status = 'active'`;

// --- Filters ------------------------------------------------------------------------

const ORG_FILTERS: PayrollReportFilterKey[] = [
  'employment_status',
  'job_title_ids',
  'cost_center_ids',
  'business_unit_ids',
  'department_ids',
  'location_ids',
  'search',
  'column_filters',
];

const CURRENT_FILTERS: PayrollReportFilterKey[] = [
  'currency',
  'pay_group_ids',
  'remuneration_type',
  ...ORG_FILTERS,
];

/** Numeric-looking employee numbers sort numerically (1, 889, 1001), others alphabetically. */
const BY_EMPLOYEE = 'LENGTH(e.employee_number) ASC NULLS LAST, e.employee_number ASC NULLS LAST';

// --- Definitions --------------------------------------------------------------------

const CTC_SUM = (parts: string[]) => parts.map((part) => `COALESCE(${part}, 0)`).join(' + ');

const DEFINITIONS: PayrollReportDefinition[] = [
  {
    type: PayrollReportType.BONUS_STATUS_REPORT,
    title: 'Bonus Status Report',
    description: "View employees' Bonus status with paid date and remarks for chosen date range.",
    filenameBase: 'bonus-status-report',
    filters: ['country', 'pay_group_ids', 'date_range', ...ORG_FILTERS],
    requiredFilters: ['pay_group_ids', 'date_range'],
    source: BONUS_SOURCE,
    payGroupSql: 'COALESCE(src.bonus_pay_group_id, e.pay_group_id)',
    dateSql: 'src.payout_due_on',
    columns: [
      ...EMPLOYEE,
      ...orgColumns(payGroup('COALESCE(src.bonus_pay_group, e.pay_group)')),
      col(
        'payroll_type',
        'Payroll Type',
        'text',
        "INITCAP(REPLACE(NULLIF(TRIM(src.run_type), ''), '_', ' '))",
        { fallback: NOT_AVAILABLE },
      ),
      col('bonus_type', 'Bonus Type', 'text', 'src.bonus_type'),
      money('payable_amount', 'Payable Amount', 'src.bonus_amount'),
      col('payout_date', 'Payout Date', 'date', 'src.payout_due_on'),
      col('note', 'Note', 'text', 'src.note'),
      money(
        'paid_amount',
        'Paid Amount',
        "CASE WHEN UPPER(src.payment_status) IN ('PAID', 'PROCESSED', 'SETTLED') THEN src.bonus_amount END",
      ),
      col('paid_date', 'Paid Date', 'date', 'src.paid_on'),
      col(
        'status',
        'Status',
        'text',
        "INITCAP(REPLACE(NULLIF(TRIM(src.payment_status), ''), '_', ' '))",
      ),
      na('remarks', 'Remarks'),
    ],
    orderBy: `src.payout_due_on DESC NULLS LAST, ${BY_EMPLOYEE}, src.employee_bonus_id`,
    formats: ['xlsx'],
  },
  {
    type: PayrollReportType.CURRENT_CTC,
    title: 'Current CTC',
    description:
      'View current CTC breakup with all Salary Components, Bonuses, Perks and other component Charges.',
    filenameBase: 'current-ctc',
    filters: CURRENT_FILTERS,
    requiredFilters: [],
    source: CURRENT_SALARY_SOURCE,
    breakupSql: 'src.salary_breakup',
    bonusesSql: 'src.bonuses',
    remunerationSql: CURRENT_REMUNERATION,
    where: [ON_PAYROLL],
    columns: [
      ...EMPLOYEE,
      DATE_OF_JOINING,
      payGroup(),
      CURRENT_REMUNERATION_LABEL,
      ...orgColumns().slice(1),
      REVISION_EFFECTIVE_FROM,
      LAST_UPDATED_ON,
      money(
        'total_ctc',
        'Total CTC',
        CTC_SUM([REGULAR_SALARY_SQL, 'src.total_bonus', 'src.total_perk']),
      ),
      money('total_bonus', 'Total Bonus', 'src.total_bonus'),
      BONUS_TYPES,
      money('total_perk', 'Total Perk', 'src.total_perk'),
      money('regular_salary', 'Regular Salary', REGULAR_SALARY_SQL),
      EARNINGS,
      TOTAL,
      OTHER_COMPONENTS,
    ],
    orderBy: `${BY_EMPLOYEE}, e.user_id`,
    formats: ['xlsx'],
  },
  {
    type: PayrollReportType.CURRENT_REGULAR_SALARY,
    title: 'Current Regular Salary',
    description: 'View current regular salary with salary structure name and effective date.',
    filenameBase: 'current-regular-salary',
    filters: CURRENT_FILTERS,
    requiredFilters: [],
    source: CURRENT_SALARY_SOURCE,
    remunerationSql: CURRENT_REMUNERATION,
    where: [ON_PAYROLL],
    columns: [
      ...EMPLOYEE,
      DATE_OF_JOINING,
      payGroup(),
      CURRENT_REMUNERATION_LABEL,
      ...orgColumns().slice(1),
      col('structure_name', 'Structure Name', 'text', 'src.structure_name', {
        fallback: NOT_AVAILABLE,
      }),
      money('salary', 'Salary', REGULAR_SALARY_SQL),
      REVISION_EFFECTIVE_FROM,
      LAST_UPDATED_ON,
    ],
    orderBy: `${BY_EMPLOYEE}, e.user_id`,
    formats: ['xlsx'],
  },
  {
    type: PayrollReportType.CURRENT_SALARY_STRUCTURE,
    title: 'Current Salary Structure',
    description:
      'View current salary breakup of employees with all Salary Components and Contributions.',
    filenameBase: 'current-salary-structure',
    filters: ['country', 'pay_group_ids', 'remuneration_type', 'frequency', ...ORG_FILTERS],
    requiredFilters: ['pay_group_ids', 'remuneration_type', 'frequency'],
    source: CURRENT_SALARY_SOURCE,
    breakupSql: 'src.salary_breakup',
    remunerationSql: CURRENT_REMUNERATION,
    where: [ON_PAYROLL],
    columns: [
      ...EMPLOYEE,
      DATE_OF_JOINING,
      payGroup(),
      CURRENT_REMUNERATION_LABEL,
      ...orgColumns().slice(1),
      col('frequency', 'Frequency', 'text', 'NULL::text', { computed: 'frequency', hidden: true }),
      REVISION_EFFECTIVE_FROM,
      LAST_UPDATED_ON,
      money('annual', 'Annual', REGULAR_SALARY_SQL, { scaled: true }),
      EARNINGS,
      TOTAL,
      OTHER_COMPONENTS,
      money('net_pay', 'Net Pay', 'NULL::numeric', { computed: 'net_pay', scaled: true }),
    ],
    orderBy: `${BY_EMPLOYEE}, e.user_id`,
    formats: ['xlsx'],
  },
  {
    type: PayrollReportType.CURRENT_SALARY_STRUCTURE_WITH_BONUS,
    title: 'Current Salary Structure with Bonus',
    description: 'View current salary breakup of employees with all Salary Components and Bonus.',
    filenameBase: 'current-salary-structure-with-bonus',
    filters: CURRENT_FILTERS,
    requiredFilters: [],
    source: CURRENT_SALARY_SOURCE,
    breakupSql: 'src.salary_breakup',
    bonusesSql: 'src.bonuses',
    remunerationSql: CURRENT_REMUNERATION,
    where: [ON_PAYROLL],
    columns: [
      ...EMPLOYEE,
      DATE_OF_JOINING,
      payGroup(),
      CURRENT_REMUNERATION_LABEL,
      ...orgColumns().slice(1),
      REVISION_EFFECTIVE_FROM,
      LAST_UPDATED_ON,
      money(
        'current_salary_bonus',
        'Current Salary + Bonus',
        CTC_SUM([REGULAR_SALARY_SQL, 'src.total_bonus']),
      ),
      money('total_bonus', 'Total Bonus', 'src.total_bonus'),
      BONUS_TYPES,
      money('current_salary', 'Current Salary', REGULAR_SALARY_SQL),
      EARNINGS,
      TOTAL,
      OTHER_COMPONENTS,
    ],
    orderBy: `${BY_EMPLOYEE}, e.user_id`,
    formats: ['xlsx'],
  },
  {
    type: PayrollReportType.EMPLOYEE_CTC_REPORT,
    title: 'Employee CTC Report',
    description: 'View employee CTC details for a chosen date range.',
    filenameBase: 'employee-ctc-report',
    filters: ['pay_group_ids', 'date_range', 'remuneration_type', ...ORG_FILTERS],
    requiredFilters: ['pay_group_ids', 'date_range', 'remuneration_type'],
    source: REVISIONS_SOURCE,
    breakupSql: 'src.salary_breakup',
    payGroupSql: REVISION_PAY_GROUP,
    remunerationSql: normaliseRemuneration(
      "COALESCE(NULLIF(TRIM(src.remuneration_type), ''), e.remuneration_type)",
    ),
    dateSql: 'src.effective_from',
    columns: [
      ...EMPLOYEE,
      DATE_OF_JOINING,
      REVISION_PAY_GROUP_COLUMN,
      CURRENT_REMUNERATION_LABEL,
      ...orgColumns().slice(1),
      col('ctc_effective_from_date', 'CTC Effective From Date', 'date', 'src.effective_from'),
      col('version', 'Version', 'number', 'src.version'),
      money('ctc', 'CTC', CTC_SUM(['src.regular_salary', 'src.bonus_amount'])),
      money('total_bonus', 'Total Bonus', 'src.bonus_amount'),
      money('total_outside_components', 'Total Outside Components', 'NULL::numeric', {
        computed: 'outside_total',
      }),
      EARNINGS,
      OTHER_COMPONENTS,
    ],
    orderBy: `${BY_EMPLOYEE}, src.effective_from DESC, src.revision_id`,
    formats: ['xlsx'],
    // Keka offers no Schedule control on this report.
    schedulable: false,
  },
  {
    type: PayrollReportType.FINANCIAL_INFORMATION,
    title: 'Financial Information',
    description: "View employees' Financial details (Bank, Statutory and Identity information).",
    filenameBase: 'financial-information',
    filters: ['currency', 'pay_group_ids', ...ORG_FILTERS],
    requiredFilters: [],
    source: FINANCIAL_SOURCE,
    where: ['e.pay_group_id IS NOT NULL'],
    columns: [
      ...EMPLOYEE,
      ...orgColumns(),
      col('payment_mode', 'Payment Mode', 'text', PAYMENT_MODE_SQL, { fallback: NOT_AVAILABLE }),
      col('bank_name', 'Bank Name', 'text', 'src.bank_name', { fallback: NOT_AVAILABLE }),
      col('account_number', 'Account Number', 'text', 'src.account_number', {
        fallback: NOT_AVAILABLE,
      }),
      col('name_on_the_account', 'Name on the account', 'text', 'src.name_on_account', {
        fallback: NOT_AVAILABLE,
      }),
      col('ifsc_code', 'IFSC Code', 'text', 'src.ifsc_code', { fallback: NOT_AVAILABLE }),
      col('pan_number', 'PAN Number', 'text', 'src.pan_number', { fallback: NOT_AVAILABLE }),
      col(
        'date_of_birth_on_pan',
        'Date Of Birth on PAN',
        'text',
        jsonText('src.pan_data', ['dob', 'date_of_birth', 'dateOfBirth']),
        { fallback: NOT_AVAILABLE },
      ),
      col(
        'name_on_pan_card',
        'Name on PAN Card',
        'text',
        jsonText('src.pan_data', ['name', 'full_name', 'fullName', 'name_on_card']),
        { fallback: NOT_AVAILABLE },
      ),
      col(
        'parent_s_spouse_s_name',
        "Parent's/Spouse's Name",
        'text',
        jsonText('src.pan_data', ['father_name', 'fatherName', 'care_of', 'careOf']),
        { fallback: NOT_AVAILABLE },
      ),
      col('aadhaar_card_number', 'Aadhaar Card Number', 'text', MASKED_AADHAAR_SQL, {
        fallback: NOT_AVAILABLE,
      }),
      col(
        'aadhaar_enrolment_no',
        'Aadhaar Enrolment No',
        'text',
        jsonText('src.aadhaar_data', ['enrolment_no', 'enrolmentNumber', 'eid']),
        { fallback: NOT_AVAILABLE },
      ),
      col(
        'name_as_on_aadhaar_card',
        'Name (As on Aadhaar Card)',
        'text',
        jsonText('src.aadhaar_data', ['name', 'full_name', 'fullName']),
        { fallback: NOT_AVAILABLE },
      ),
      col(
        'date_of_birth_on_aadhaar',
        'Date Of Birth on Aadhaar',
        'text',
        jsonText('src.aadhaar_data', ['dob', 'date_of_birth', 'dateOfBirth']),
        { fallback: NOT_AVAILABLE },
      ),
      col('address_on_aadhaar', 'Address on Aadhaar', 'text', ADDRESS_SQL, {
        fallback: NOT_AVAILABLE,
      }),
      col(
        'gender_on_aadhaar',
        'Gender on Aadhaar',
        'text',
        jsonText('src.aadhaar_data', ['gender']),
        { fallback: NOT_AVAILABLE },
      ),
      col('abry_eligibility', 'ABRY Eligibility', 'text', yesNo('src.abry_eligible')),
      col(
        'pf_details_available',
        'PF Details Available',
        'text',
        yesNo('src.pf_details_available'),
      ),
      col('pf_number', 'PF Number', 'text', 'src.pf_number'),
      col('pf_date_joined', 'PF Date Joined', 'date', 'src.pf_joining_date'),
      col('pf_account_name', 'PF Account Name', 'text', 'src.name_on_pf_account'),
      col('uan', 'UAN', 'text', 'src.uan'),
      col('esi_eligible', 'ESI Eligible', 'text', yesNo('src.esi_eligible')),
      col('esi_number', 'ESI Number', 'text', 'src.esi_number'),
      col('pt_state', 'PT State', 'text', 'src.pt_state'),
      col('pt_registered_location', 'PT Registered Location', 'text', 'src.pt_registered_location'),
    ],
    orderBy: `${BY_EMPLOYEE}, e.user_id`,
    formats: ['xlsx'],
  },
  {
    type: PayrollReportType.PAYGROUP_CONFIGURATION_BASED_CTC,
    title: 'Paygroup Configuration Based CTC',
    description:
      "View annual CTC report honoring each component's Part of CTC / Outside CTC classification, in the pay register component-wise breakup format.",
    filenameBase: 'paygroup-configuration-based-ctc',
    filters: CURRENT_FILTERS,
    requiredFilters: [],
    source: CURRENT_SALARY_SOURCE,
    breakupSql: 'src.salary_breakup',
    remunerationSql: CURRENT_REMUNERATION,
    where: [ON_PAYROLL],
    columns: [
      ...EMPLOYEE,
      DATE_OF_JOINING,
      payGroup('e.pay_group', { hidden: true }),
      CURRENT_REMUNERATION_LABEL,
      EMPLOYMENT_STATUS,
      JOB_TITLE,
      DEPARTMENT,
      LOCATION,
      BUSINESS_UNIT,
      COST_CENTER,
      { dynamic: 'inside_components' },
      money('inside_total_a', 'Inside total(A)', 'NULL::numeric', { computed: 'inside_total' }),
      { dynamic: 'outside_components' },
      money('outside_total_b', 'Outside total(B)', 'NULL::numeric', { computed: 'outside_total' }),
      money('total_a_b', 'Total(A+B)', 'NULL::numeric', { computed: 'inside_outside_total' }),
    ],
    orderBy: `${BY_EMPLOYEE}, e.user_id`,
    formats: ['xlsx'],
    // Keka offers no Schedule control on this report.
    schedulable: false,
  },
  {
    type: PayrollReportType.PERKS_INFORMATION,
    title: 'Perks Information',
    description: "View employees' Perquisites Information with taxable Perquisite amount.",
    filenameBase: 'perks-information',
    filters: ['pay_group_ids', 'financial_year', ...ORG_FILTERS],
    requiredFilters: ['pay_group_ids', 'financial_year'],
    source: PERK_SOURCE,
    financialYearSql: 'src.effective_from',
    columns: [
      ...EMPLOYEE,
      ...orgColumns(),
      col('perquisite', 'Perquisite', 'text', 'src.perk_type'),
      na('perquisite_type', 'Perquisite Type'),
      money('amount', 'Amount', 'src.amount'),
      money('taxable_amount', 'Taxable Amount', 'NULL::numeric', { fallback: NOT_AVAILABLE }),
    ],
    orderBy: `${BY_EMPLOYEE}, src.effective_from, src.employee_perk_id`,
    formats: ['xlsx'],
  },
  {
    type: PayrollReportType.SALARY_REVISION_REPORT,
    title: 'Salary Revision Report',
    description: "View employees' revised Salary with percentage change and effective date.",
    filenameBase: 'salary-revision-report',
    filters: ['pay_group_ids', 'date_range', ...ORG_FILTERS],
    requiredFilters: ['pay_group_ids', 'date_range'],
    source: REVISIONS_SOURCE,
    payGroupSql: REVISION_PAY_GROUP,
    dateSql: 'src.effective_from',
    columns: [
      ...EMPLOYEE,
      ...orgColumns(REVISION_PAY_GROUP_COLUMN),
      money(
        'previous_ctc',
        'Previous CTC',
        `CASE WHEN src.previous_revision_id IS NOT NULL THEN ${CTC_SUM(['src.previous_regular_salary', 'src.previous_bonus_amount'])} END`,
        { fallback: NOT_AVAILABLE },
      ),
      money('revised_ctc', 'Revised CTC', CTC_SUM(['src.regular_salary', 'src.bonus_amount'])),
      col(
        'percentage_change_in_ctc',
        'Percentage Change in CTC',
        'number',
        percentChange(
          CTC_SUM(['src.previous_regular_salary', 'src.previous_bonus_amount']),
          CTC_SUM(['src.regular_salary', 'src.bonus_amount']),
        ),
        { fallback: NOT_AVAILABLE },
      ),
      money(
        'amount_change_in_ctc',
        'Amount Change in CTC',
        `CASE WHEN src.previous_revision_id IS NOT NULL THEN (${CTC_SUM(['src.regular_salary', 'src.bonus_amount'])}) - (${CTC_SUM(['src.previous_regular_salary', 'src.previous_bonus_amount'])}) END`,
        { fallback: NOT_AVAILABLE },
      ),
      money('previous_regular_salary', 'Previous Regular Salary', 'src.previous_regular_salary', {
        fallback: NOT_AVAILABLE,
      }),
      money('revised_regular_salary', 'Revised Regular Salary', 'src.regular_salary'),
      col(
        'percentage_change_in_regular_salary',
        'Percentage Change in Regular Salary',
        'number',
        percentChange('src.previous_regular_salary', 'src.regular_salary'),
        { fallback: NOT_AVAILABLE },
      ),
      money(
        'amount_change_in_regular_salary',
        'Amount Change in Regular Salary',
        'src.regular_salary - src.previous_regular_salary',
        { fallback: NOT_AVAILABLE },
      ),
      col('revised_on_utc', 'Revised On (UTC)', 'datetime', 'src.created_at'),
      col('effective_from', 'Effective From', 'date', 'src.effective_from'),
      col('revised_by', 'Revised By', 'text', 'src.revised_by', { fallback: NOT_AVAILABLE }),
    ],
    orderBy: `src.effective_from DESC, ${BY_EMPLOYEE}, src.revision_id`,
    formats: ['xlsx'],
  },
  {
    type: PayrollReportType.EMPLOYEE_BANK_DETAILS_REPORT,
    title: 'Employee Bank Details Report',
    description: 'Employee Bank Details Report',
    filenameBase: 'employee-bank-details-report',
    filters: ['search', 'column_filters'],
    requiredFilters: [],
    source: BANK_SOURCE,
    columns: [
      EMPLOYEE_NUMBER,
      col('full_name', 'Full Name', 'text', 'e.employee_name'),
      col('employee_user_id', 'Employee User Id', 'text', 'e.user_id::text', {
        detailOf: 'full_name',
      }),
      col('salary_payment_mode', 'Salary Payment Mode', 'text', PAYMENT_MODE_SQL, {
        fallback: NOT_AVAILABLE,
      }),
      col('bank_name', 'Bank Name', 'text', 'src.bank_name', { fallback: NOT_AVAILABLE }),
      col('account_number', 'Account Number', 'text', 'src.account_number', {
        fallback: NOT_AVAILABLE,
      }),
      col('name_on_the_account', 'Name on the Account', 'text', 'src.name_on_account', {
        fallback: NOT_AVAILABLE,
      }),
      col('ifsc_code', 'IFSC Code', 'text', 'src.ifsc_code', { fallback: NOT_AVAILABLE }),
    ],
    orderBy: `${BY_EMPLOYEE}, e.user_id`,
    formats: ['xlsx'],
    // A Keka custom report: Download only.
    schedulable: false,
  },
];

/** (new - old) / old * 100, 2 decimals; null without a previous revision or from zero. */
function percentChange(oldSql: string, newSql: string): string {
  return `CASE WHEN src.previous_revision_id IS NOT NULL AND (${oldSql}) <> 0
    THEN ROUND((((${newSql}) - (${oldSql})) / (${oldSql}) * 100)::numeric, 2) END`;
}

/**
 * Keka reports HRMS has no data for. They are listed in the catalog (with
 * Keka's filters and columns) but cannot run, download, be saved or scheduled.
 */
const UNAVAILABLE: UnavailablePayrollReport[] = [
  {
    type: PayrollReportType.AIR_TICKET_BOOKING_HISTORY,
    title: 'Air Ticket Booking History',
    description:
      'This report shows all air ticket booking requests along with their booking details.',
    reason:
      'HRMS has no air ticket requests or bookings yet (air ticket policy is not implemented).',
    filters: ['date_range', 'business_unit_ids', 'department_ids', 'location_ids', 'search'],
    requiredFilters: ['date_range'],
    columns: [
      'Employee Number',
      'Employee Name',
      'Business Unit',
      'Department',
      'Sub Department',
      'Location',
      'Journey Type',
      'Traveling From',
      'Traveling To',
      'Onward Journey Date',
      'Return Date',
      'Number Of Passengers',
      'Booking Status',
      'Booking Amount',
    ],
    formats: ['xlsx'],
  },
  {
    type: PayrollReportType.AIR_TICKET_REQUEST_REPORT,
    title: 'Air Ticket Request Report',
    description: 'This report provides a list of all air ticket requests submitted by employees.',
    reason: 'HRMS has no air ticket requests yet (air ticket policy is not implemented).',
    filters: ['date_range', 'business_unit_ids', 'department_ids', 'location_ids', 'search'],
    requiredFilters: ['date_range'],
    columns: [
      'Employee Number',
      'Employee Name',
      'Business Unit',
      'Department',
      'Sub Department',
      'Location',
      'Request Type',
      'Amount',
      'Requested On',
      'Status',
      'Action Taken By',
      'Action Taken On',
      'Payment Mode',
      'Payment Date',
    ],
    formats: ['xlsx'],
  },
  {
    type: PayrollReportType.BONUS_REVISION_REPORT,
    title: 'Bonus Revision Report',
    description:
      "View employees' revised Bonus amount with status and remarks for chosen date range.",
    reason:
      'HRMS keeps only the current bonus amount (employee_bonus), not its revisions (promised amount, revised by/on).',
    filters: ['pay_group_ids', 'date_range', ...ORG_FILTERS],
    requiredFilters: ['pay_group_ids', 'date_range'],
    columns: [
      'Employee Number',
      'Employee Name',
      'Pay Group',
      'Employment Status',
      'Worker Type',
      'Job Title',
      'Department',
      'Sub Department',
      'Location',
      'Business Unit',
      'Cost Center',
      'Bonus Type',
      'Amount Promised',
      'Revised Amount',
      'Note',
      'Revised By',
      'Revised On',
      'Payout Date',
      'Total Paid Amount',
      'Last Paid on',
      'Status',
      'Remarks',
    ],
    formats: ['xlsx'],
  },
  {
    type: PayrollReportType.LEAVE_ADVANCE_LIABILITY_REPORT,
    title: 'Leave Advance Liability Report',
    description: 'View leave advance liability for eligible employees in a selected month',
    reason:
      'HRMS has no leave advance domain yet (LEAVE_ADVANCE_DOMAIN_NOT_AVAILABLE); the report applies to GCC countries only.',
    filters: [
      'pay_group_ids',
      'cost_center_ids',
      'business_unit_ids',
      'department_ids',
      'location_ids',
    ],
    requiredFilters: ['pay_group_ids'],
    columns: [],
    formats: ['xlsx'],
  },
];

export const PAYROLL_REPORT_DEFINITIONS: ReadonlyMap<PayrollReportType, PayrollReportDefinition> =
  new Map(DEFINITIONS.map((definition) => [definition.type, definition]));

export const UNAVAILABLE_PAYROLL_REPORTS: ReadonlyMap<PayrollReportType, UnavailablePayrollReport> =
  new Map(UNAVAILABLE.map((report) => [report.type, report]));

export function getPayrollReportDefinition(type: PayrollReportType): PayrollReportDefinition {
  const definition = PAYROLL_REPORT_DEFINITIONS.get(type);
  if (!definition) throw new NotFoundException(`Unknown payroll report "${type}"`);
  return definition;
}

/** Static columns of a definition (dynamic slots excluded). */
export const staticColumns = (definition: PayrollReportDefinition): PayrollStaticColumn[] =>
  definition.columns.filter((entry): entry is PayrollStaticColumn => !('dynamic' in entry));
