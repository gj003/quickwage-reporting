import {
  CustomReportFieldType,
  type CustomReportField,
  type CustomReportJoin,
} from './dto/employee-custom-report.dto.js';

/**
 * Every field a custom employee report can show, filter on or group by. This
 * is the only place column SQL comes from: requests name a field by key, and
 * unknown keys are rejected. Aliases come from EMPLOYEE_JOINS and FIELD_JOINS.
 * A company's own fields are added by employee-custom-report.catalogue.ts.
 *
 * Not here, because HRMS stores no value for them: sub-department, marriage
 * date and dotted line manager.
 */

const { TEXT, CHOICE, DATE } = CustomReportFieldType;

/** Trimmed text; blank counts as empty. */
const text = (sql: string) => `NULLIF(TRIM(${sql}), '')`;
const isoDate = (sql: string) => `TO_CHAR(${sql}, 'YYYY-MM-DD')`;
/** For dates kept as text: the leading YYYY-MM-DD, or NULL when it isn't one. */
const textDate = (sql: string) => `SUBSTRING(${sql} FROM '^\\d{4}-\\d{2}-\\d{2}')`;
/** "ON_LEAVE" -> "On leave" */
const words = (sql: string) =>
  `NULLIF(UPPER(LEFT(${sql}, 1)) || LOWER(REPLACE(SUBSTRING(${sql} FROM 2), '_', ' ')), '')`;
const name = (...parts: string[]) =>
  `NULLIF(CONCAT_WS(' ', ${parts.map((part) => text(part)).join(', ')}), '')`;

/**
 * Same rule as calculateInProbation in HRMS: joining date + policy duration,
 * plus a day when the policy says so. Months overflow as they do in
 * JavaScript (31 Jan + 1 month = 3 Mar), so both systems show the same date.
 */
const PROBATION_END = `(CASE WHEN pp.probation_period_duration > 0 THEN CASE pp.probation_period_duration_unit
    WHEN 'MONTHS' THEN (DATE_TRUNC('month', j.date_of_joining::timestamp)
      + MAKE_INTERVAL(months => pp.probation_period_duration))::date
      + (EXTRACT(DAY FROM j.date_of_joining)::int - 1)
    WHEN 'WEEKS' THEN j.date_of_joining + pp.probation_period_duration * 7
    ELSE j.date_of_joining + pp.probation_period_duration
  END + CASE WHEN pp.probation_end_date_day_after_completion THEN 1 ELSE 0 END END)`;

const yesNo = (sql: string) => `CASE ${sql} WHEN TRUE THEN 'Yes' WHEN FALSE THEN 'No' END`;

/** Only the last characters of an ID number, or none of them when it is too short to hide the rest. */
const masked = (sql: string, visible: number) =>
  `CASE WHEN LENGTH(${sql}) > ${visible}
    THEN REPEAT('X', LENGTH(${sql}) - ${visible}) || RIGHT(${sql}, ${visible})
    ELSE REPEAT('X', LENGTH(${sql})) END`;

/** An employee's document of one type; HRMS has stored the type in several spellings. */
const identityJoin = (alias: string, types: string[]) => `LEFT JOIN LATERAL (
    SELECT d.id_number, d.name_on_card, d.dob, d.parent_spouse_name, d.nationality,
      d.date_of_issue, d.date_of_expiry
    FROM employee_identity_document d
    WHERE d.user_id = u.user_id AND d.company_id = u.company_id AND d.deleted_at IS NULL
      AND d.status <> 'not_applicable'
      AND REGEXP_REPLACE(LOWER(d.photo_id_type), '[ -]', '_', 'g')
        IN (${types.map((type) => `'${type}'`).join(', ')})
    ORDER BY d.created_at DESC LIMIT 1
  ) ${alias} ON TRUE`;

/** Each join returns at most one row per employee. */
export const FIELD_JOINS: Record<CustomReportJoin, string> = {
  manager: `LEFT JOIN "user" m ON m.user_id = j.reporting_manager_user_id AND m.company_id = u.company_id
LEFT JOIN user_info mi ON mi.user_id = m.user_id AND mi.deleted_at IS NULL`,
  // The reporting manager's own reporting manager.
  l2_manager: `LEFT JOIN "user" m1 ON m1.user_id = j.reporting_manager_user_id AND m1.company_id = u.company_id
LEFT JOIN job_details mj ON mj.user_id = m1.user_id AND mj.deleted_at IS NULL
LEFT JOIN "user" m2 ON m2.user_id = mj.reporting_manager_user_id AND m2.company_id = u.company_id
LEFT JOIN user_info m2i ON m2i.user_id = m2.user_id AND m2i.deleted_at IS NULL`,
  address: `LEFT JOIN LATERAL (
    SELECT a.line_1, a.line_2, a.city, a.state, a.country, a.pin_code FROM hrms_address a
    WHERE a.user_id = u.user_id AND a.deleted_at IS NULL
    ORDER BY a.is_default DESC, a.id DESC LIMIT 1
  ) addr ON TRUE`,
  // Deleted shifts and policies count as none, as in HRMS.
  onboarding: `LEFT JOIN user_onboarding ob ON ob.user_id = u.user_id AND ob.deleted_at IS NULL
LEFT JOIN shift_templates st ON st.shift_id = ob.shift_id AND st.company_id = u.company_id
  AND st.deleted_at IS NULL
LEFT JOIN weekly_off wo ON wo.weekly_off_id = ob.weekly_off_id AND wo.company_id = u.company_id
  AND wo.deleted_at IS NULL
LEFT JOIN onboarding_probation_policy pp
  ON pp.onboarding_probation_policy_id = ob.onboarding_probation_policy_id
  AND pp.company_id = u.company_id AND pp.deleted_at IS NULL
LEFT JOIN company_leave_plans lp
  ON lp.company_leave_plan_id = ob.company_leave_plan_id AND lp.company_id = u.company_id
  AND lp.deleted_at IS NULL
LEFT JOIN holiday_calendars hc
  ON hc.holiday_calendar_id = ob.company_holiday_calendar_id AND hc.company_id = u.company_id
  AND hc.deleted_at IS NULL
LEFT JOIN attendance_timetracking_policy tp
  ON tp.attendance_timetrackingpolicicy_id = ob.attendance_timetracking_policy_id
  AND tp.company_id = u.company_id AND tp.deleted_at IS NULL
LEFT JOIN penalization_policies pen
  ON pen.id = ob.penalization_policy_id AND pen.company_id = u.company_id
  AND pen.deleted_at IS NULL
LEFT JOIN notice_period_policy np
  ON np.notice_period_policy_id = ob.notice_period_policy_id AND np.company_id = u.company_id
  AND np.deleted_at IS NULL
LEFT JOIN expense_policies ep
  ON ep.expense_policy_id = ob.expense_policy_id AND ep.company_id = u.company_id
  AND ep.deleted_at IS NULL`,
  // The exit request HRMS treats as current.
  exit: `LEFT JOIN LATERAL (
    SELECT er.last_working_day, er.status, er.initiation_reason, er.reason, er.additional_notes,
      er.resignation_notice_date, er.preferred_last_working_date, er.ok_to_rehire,
      er.serving_notice_period
    FROM employee_exit_request er
    WHERE er.employee_id = u.user_id AND er.deleted_at IS NULL
      AND er.status IN ('PENDING', 'APPROVED', 'EXITED')
    ORDER BY er.created_at DESC LIMIT 1
  ) ex ON TRUE`,
  pan: identityJoin('pan', ['pan', 'pan_card']),
  aadhaar: identityJoin('aadhaar', ['aadhaar', 'aadhaar_card', 'aadhar', 'aadhar_card']),
  passport: identityJoin('passport', ['passport']),
};

type FieldOptions = Pick<CustomReportField, 'sensitive' | 'join' | 'fullSql'>;
type FieldRow = [
  key: string,
  label: string,
  type: CustomReportFieldType,
  sql: string,
  options?: FieldOptions,
];

const group = (label: string, rows: FieldRow[]): CustomReportField[] =>
  rows.map(([key, fieldLabel, type, sql, options]) => ({
    key,
    label: fieldLabel,
    group: label,
    type,
    sql,
    ...options,
  }));

const PERSONAL: FieldOptions = { sensitive: true };
const MANAGER: FieldOptions = { join: 'manager' };
const L2_MANAGER: FieldOptions = { join: 'l2_manager' };
const EXIT: FieldOptions = { join: 'exit' };
/** Why someone leaves, and what was decided about them. */
const EXIT_PRIVATE: FieldOptions = { join: 'exit', sensitive: true };
const ADDRESS: FieldOptions = { join: 'address', sensitive: true };
const identity = (join: 'pan' | 'aadhaar' | 'passport'): FieldOptions => ({
  join,
  sensitive: true,
});
const idNumber = (
  join: 'pan' | 'aadhaar' | 'passport',
  label: string,
  visible: number,
): FieldRow => {
  const fullSql = `NULLIF(REGEXP_REPLACE(${join}.id_number, '\\s', '', 'g'), '')`;
  return [`${join}_number`, label, TEXT, masked(fullSql, visible), { ...identity(join), fullSql }];
};
const ONBOARDING: FieldOptions = { join: 'onboarding' };

export const FULL_NAME_SQL = name('ui.first_name', 'ui.middle_name', 'ui.last_name');

export const CUSTOM_REPORT_FIELDS: readonly CustomReportField[] = [
  ...group('Basic info', [
    ['employee_id', 'Employee ID', TEXT, text('u.emp_id')],
    ['full_name', 'Full name', TEXT, FULL_NAME_SQL],
    ['first_name', 'First name', TEXT, text('ui.first_name')],
    ['middle_name', 'Middle name', TEXT, text('ui.middle_name')],
    ['last_name', 'Last name', TEXT, text('ui.last_name')],
    ['display_name', 'Display name', TEXT, text('ui.display_name')],
    [
      'profile_picture',
      'Profile picture',
      CHOICE,
      `CASE WHEN ${text('ui.profile_picture_s3_url')} IS NULL THEN 'Not uploaded' ELSE 'Uploaded' END`,
    ],
  ]),
  ...group('Personal', [
    [
      'gender',
      'Gender',
      CHOICE,
      `CASE ui.gender WHEN 'M' THEN 'Male' WHEN 'F' THEN 'Female' WHEN 'O' THEN 'Other' ELSE ${words('ui.gender')} END`,
      PERSONAL,
    ],
    ['date_of_birth', 'Date of birth', DATE, textDate('ui.dob'), PERSONAL],
    ['blood_group', 'Blood group', CHOICE, text('ui.blood_group'), PERSONAL],
    ['marital_status', 'Marital status', CHOICE, words('ui.marital_status'), PERSONAL],
    ['nationality', 'Nationality', CHOICE, text('ui.nationality'), PERSONAL],
  ]),
  ...group('Job', [
    ['status', 'Status', CHOICE, words('u.active_status')],
    ['designation', 'Designation', CHOICE, text('des.name')],
    ['secondary_job_title', 'Secondary job title', TEXT, text('j.secondary_job_title')],
    ['department', 'Department', CHOICE, text('d.name')],
    ['business_unit', 'Business unit', CHOICE, text('bu.name')],
    ['location', 'Location', CHOICE, `NULLIF(CONCAT_WS(', ', loc.title, loc.city), '')`],
    ['legal_entity', 'Legal entity', CHOICE, text('le.registered_company_name')],
    ['manager', 'Reporting manager', TEXT, name('mi.first_name', 'mi.last_name'), MANAGER],
    ['manager_email', 'Manager email', TEXT, text('m.email'), MANAGER],
    ['l2_manager', 'L2 manager', TEXT, name('m2i.first_name', 'm2i.last_name'), L2_MANAGER],
    ['l2_manager_email', 'L2 manager email', TEXT, text('m2.email'), L2_MANAGER],
    ['worker_type', 'Worker type', CHOICE, words('j.employment_type')],
    [
      'time_type',
      'Time type',
      CHOICE,
      `CASE j.employment_time_type WHEN 'FULLTIME' THEN 'Full time' WHEN 'PARTTIME' THEN 'Part time' ELSE ${words('j.employment_time_type')} END`,
    ],
    ['band', 'Band', CHOICE, text('j.pay_band')],
    ['cost_center', 'Cost centre', CHOICE, text('j.cost_center')],
    ['date_of_joining', 'Date of joining', DATE, isoDate('j.date_of_joining')],
    ['probation_end', 'Probation ends', DATE, isoDate(PROBATION_END), ONBOARDING],
  ]),
  ...group('Exit', [
    ['last_working_day', 'Last working day', DATE, isoDate('ex.last_working_day'), EXIT],
    ['exit_status', 'Exit status', CHOICE, words('ex.status'), EXIT],
    [
      'exit_type',
      'Exit type',
      CHOICE,
      `CASE ex.initiation_reason WHEN 'EMPLOYEE_RESIGNATION' THEN 'Resignation' WHEN 'COMPANY_TERMINATION' THEN 'Termination' ELSE ${words('ex.initiation_reason')} END`,
      EXIT_PRIVATE,
    ],
    ['exit_reason', 'Exit reason', TEXT, text('ex.reason'), EXIT_PRIVATE],
    ['exit_notes', 'Exit notes', TEXT, text('ex.additional_notes'), EXIT_PRIVATE],
    [
      'resignation_date',
      'Resignation notice date',
      DATE,
      isoDate('ex.resignation_notice_date'),
      EXIT,
    ],
    [
      'preferred_last_working_day',
      'Preferred last working day',
      DATE,
      isoDate('ex.preferred_last_working_date'),
      EXIT,
    ],
    ['serving_notice', 'Serving notice period', CHOICE, yesNo('ex.serving_notice_period'), EXIT],
    ['ok_to_rehire', 'OK to rehire', CHOICE, yesNo('ex.ok_to_rehire'), EXIT_PRIVATE],
  ]),
  ...group('Contact and address', [
    ['work_email', 'Work email', TEXT, text('u.email')],
    ['personal_email', 'Personal email', TEXT, text('ui.personal_email'), PERSONAL],
    ['mobile', 'Mobile phone', TEXT, text('u.phone'), PERSONAL],
    ['work_phone', 'Work phone', TEXT, text('ui.work_number')],
    ['address_line1', 'Address line 1', TEXT, text('addr.line_1'), ADDRESS],
    ['address_line2', 'Address line 2', TEXT, text('addr.line_2'), ADDRESS],
    ['city', 'City', CHOICE, text('addr.city'), ADDRESS],
    ['state', 'State', CHOICE, text('addr.state'), ADDRESS],
    ['country', 'Country', CHOICE, text('addr.country'), ADDRESS],
    ['pin_code', 'PIN code', TEXT, text('addr.pin_code'), ADDRESS],
  ]),
  ...group('Identity documents', [
    idNumber('pan', 'PAN number', 4),
    ['pan_name', 'Name on PAN', TEXT, text('pan.name_on_card'), identity('pan')],
    ['pan_dob', 'Date of birth on PAN', DATE, isoDate('pan.dob'), identity('pan')],
    [
      'pan_parent_name',
      'Parent or spouse on PAN',
      TEXT,
      text('pan.parent_spouse_name'),
      identity('pan'),
    ],
    idNumber('aadhaar', 'Aadhaar number', 4),
    ['aadhaar_name', 'Name on Aadhaar', TEXT, text('aadhaar.name_on_card'), identity('aadhaar')],
    ['aadhaar_dob', 'Date of birth on Aadhaar', DATE, isoDate('aadhaar.dob'), identity('aadhaar')],
    idNumber('passport', 'Passport number', 3),
    [
      'passport_name',
      'Name on passport',
      TEXT,
      text('passport.name_on_card'),
      identity('passport'),
    ],
    [
      'passport_nationality',
      'Nationality on passport',
      CHOICE,
      text('passport.nationality'),
      identity('passport'),
    ],
    [
      'passport_issued',
      'Passport issued',
      DATE,
      isoDate('passport.date_of_issue'),
      identity('passport'),
    ],
    [
      'passport_expires',
      'Passport expires',
      DATE,
      isoDate('passport.date_of_expiry'),
      identity('passport'),
    ],
  ]),
  ...group('Attendance and policies', [
    ['shift', 'Shift', CHOICE, text('st.name'), ONBOARDING],
    ['weekly_off', 'Weekly off', CHOICE, text('wo.name'), ONBOARDING],
    [
      'capture_scheme',
      'Attendance capture',
      CHOICE,
      words('ob.attendance_capture_scheme'),
      ONBOARDING,
    ],
    ['tracking_policy', 'Time tracking policy', CHOICE, text('tp.policy_name'), ONBOARDING],
    ['penalization_policy', 'Penalisation policy', CHOICE, text('pen.policy_name'), ONBOARDING],
    [
      'overtime',
      'Overtime',
      CHOICE,
      `CASE ob.overtime WHEN 'STANDARD_OT' THEN 'Standard overtime' ELSE ${words('ob.overtime')} END`,
      ONBOARDING,
    ],
    [
      'payroll_time_source',
      'Payroll time source',
      CHOICE,
      words('ob.payroll_time_source'),
      ONBOARDING,
    ],
    ['leave_plan', 'Leave plan', CHOICE, text('lp.plan_name'), ONBOARDING],
    ['holiday_calendar', 'Holiday calendar', CHOICE, text('hc.calendar_name'), ONBOARDING],
    ['probation_policy', 'Probation policy', CHOICE, text('pp.policy_name'), ONBOARDING],
    ['notice_period', 'Notice period', CHOICE, text('np.notice_period_title'), ONBOARDING],
    ['expense_policy', 'Expense policy', CHOICE, text('ep.policy_name'), ONBOARDING],
  ]),
];
