import { BadRequestException } from '@nestjs/common';
import {
  EMPLOYEE_JOINS,
  ParamBinder,
  buildEmployeeWhere,
  type EmployeeQueryContext,
} from './employee-query-base.js';

/**
 * Keka "Employee Info" reports that are plain per-employee lists. Each one is
 * a column list plus optional extra joins and conditions on top of the shared
 * employee query (company, filters, viewer scope).
 *
 * Not here, because HRMS has no data for them: Custom Field Details and
 * Employee Details With Custom Fields (HRMS custom fields only cover
 * recruitment entities, not employees).
 */

export interface InfoColumn {
  label: string;
  sql: string;
}

export interface EmployeeInfoReport {
  title: string;
  description: string;
  columns: readonly InfoColumn[];
  /** Extra joins after the shared employee joins. Fixed SQL only. */
  joins?: string;
  /** Extra WHERE conditions; values go through `bind`. */
  where?: (query: Record<string, string | undefined>, bind: (value: unknown) => string) => string[];
}

const EMP_ID: InfoColumn = { label: 'Employee ID', sql: 'u.emp_id' };
const EMP_NAME: InfoColumn = {
  label: 'Employee Name',
  sql: `NULLIF(TRIM(CONCAT_WS(' ', ui.first_name, ui.middle_name, ui.last_name)), '')`,
};
const WORK_EMAIL: InfoColumn = { label: 'Work Email', sql: 'u.email' };
const STATUS: InfoColumn = { label: 'Status', sql: 'u.active_status' };
const DEPARTMENT: InfoColumn = { label: 'Department', sql: 'd.name' };
const DESIGNATION: InfoColumn = { label: 'Designation', sql: 'des.name' };
const BUSINESS_UNIT: InfoColumn = { label: 'Business Unit', sql: 'bu.name' };
const LEGAL_ENTITY: InfoColumn = { label: 'Legal Entity', sql: 'le.registered_company_name' };
const LOCATION: InfoColumn = {
  label: 'Location',
  sql: `NULLIF(CONCAT_WS(', ', loc.title, loc.city), '')`,
};
const DATE_OF_JOINING: InfoColumn = {
  label: 'Date of Joining',
  sql: `TO_CHAR(j.date_of_joining, 'YYYY-MM-DD')`,
};
const EMPLOYMENT_TYPE: InfoColumn = { label: 'Employment Type', sql: 'j.employment_type' };
const TIME_TYPE: InfoColumn = { label: 'Time Type', sql: 'j.employment_time_type' };
const MANAGER_JOIN = `LEFT JOIN "user" m ON m.user_id = j.reporting_manager_user_id
LEFT JOIN user_info mi ON mi.user_id = m.user_id AND mi.deleted_at IS NULL`;
const MANAGER: InfoColumn = {
  label: 'Reporting Manager',
  sql: `NULLIF(TRIM(CONCAT_WS(' ', mi.first_name, mi.last_name)), '')`,
};

const DOCUMENT_STATUS_SQL = `CASE ed.status WHEN 0 THEN 'Not Submitted' WHEN 1 THEN 'Pending Verification'
  WHEN 2 THEN 'Verified' WHEN 3 THEN 'Rejected' ELSE NULL END`;

export const EMPLOYEE_INFO_REPORTS = {
  'all-employees': {
    title: 'All Employees',
    description: 'All employees in your organization.',
    columns: [
      EMP_ID,
      EMP_NAME,
      WORK_EMAIL,
      { label: 'Mobile', sql: 'u.phone' },
      STATUS,
      DEPARTMENT,
      DESIGNATION,
      LOCATION,
      DATE_OF_JOINING,
    ],
  },
  'job-details': {
    title: 'Employee Job Details',
    description: 'Employees with their job details.',
    columns: [
      EMP_ID,
      EMP_NAME,
      DESIGNATION,
      { label: 'Secondary Job Title', sql: 'j.secondary_job_title' },
      DEPARTMENT,
      BUSINESS_UNIT,
      LEGAL_ENTITY,
      LOCATION,
      { label: 'Work Country', sql: 'j.work_country' },
      EMPLOYMENT_TYPE,
      TIME_TYPE,
      { label: 'Contract Status', sql: 'j.contract_status' },
      { label: 'Pay Band', sql: 'j.pay_band' },
      { label: 'Cost Center', sql: 'j.cost_center' },
      DATE_OF_JOINING,
      { label: 'Current Role Since', sql: `TO_CHAR(j.current_role_start_date, 'YYYY-MM-DD')` },
      MANAGER,
    ],
    joins: MANAGER_JOIN,
  },
  roles: {
    title: 'Employee Roles',
    description: 'Employees with their roles and job titles.',
    columns: [
      EMP_ID,
      EMP_NAME,
      DESIGNATION,
      DEPARTMENT,
      {
        label: 'Roles',
        sql: `(SELECT STRING_AGG(r.name, ', ' ORDER BY r.name) FROM user_roles ur
    JOIN roles r ON r.id = ur.role_id AND r.deleted_at IS NULL AND r.status = 'active'
      AND r.company_id = u.company_id
    WHERE ur.user_id = u.user_id AND ur.deleted_at IS NULL)`,
      },
    ],
  },
  'without-reporting-manager': {
    title: 'Employees Without Reporting Manager',
    description: 'Employees who do not have a reporting manager.',
    columns: [
      EMP_ID,
      EMP_NAME,
      WORK_EMAIL,
      STATUS,
      DESIGNATION,
      DEPARTMENT,
      LOCATION,
      DATE_OF_JOINING,
    ],
    where: () => ['j.reporting_manager_user_id IS NULL'],
  },
  'work-experience': {
    title: 'Employee Work Experience',
    description: 'Employees with their experience in this organization and before it.',
    columns: [
      EMP_ID,
      EMP_NAME,
      DESIGNATION,
      DEPARTMENT,
      DATE_OF_JOINING,
      {
        label: 'Experience Here',
        sql: `CASE WHEN j.date_of_joining IS NULL THEN NULL ELSE CONCAT(
    EXTRACT(YEAR FROM AGE(CURRENT_DATE, j.date_of_joining))::int, ' yrs ',
    EXTRACT(MONTH FROM AGE(CURRENT_DATE, j.date_of_joining))::int, ' mos') END`,
      },
      { label: 'Days Here', sql: '(CURRENT_DATE - j.date_of_joining)' },
      { label: 'Previous Experience', sql: 'ui.previous_work_experience::text' },
    ],
  },
  'work-type': {
    title: 'Employee Work Type',
    description: 'Employees with their work type and time type.',
    columns: [
      EMP_ID,
      EMP_NAME,
      DESIGNATION,
      DEPARTMENT,
      EMPLOYMENT_TYPE,
      TIME_TYPE,
      { label: 'Contract Status', sql: 'j.contract_status' },
      { label: 'Work Country', sql: 'j.work_country' },
    ],
  },
  'profile-picture-status': {
    title: 'Employee Profile Picture Status',
    description: 'Employees with whether they have uploaded a profile picture.',
    columns: [
      EMP_ID,
      EMP_NAME,
      WORK_EMAIL,
      DESIGNATION,
      DEPARTMENT,
      {
        label: 'Profile Picture',
        sql: `CASE WHEN NULLIF(ui.profile_picture_s3_url, '') IS NULL THEN 'Not Uploaded' ELSE 'Uploaded' END`,
      },
    ],
  },
  documents: {
    title: 'Employee Documents',
    description:
      'One row per employee document with its status. Use document_type_id to see one document type.',
    columns: [
      EMP_ID,
      EMP_NAME,
      DEPARTMENT,
      { label: 'Document', sql: 'ed.document_type' },
      { label: 'Folder', sql: 'ed.folder_name' },
      { label: 'Document Status', sql: DOCUMENT_STATUS_SQL },
      {
        label: 'Not Applicable',
        sql: `CASE WHEN ed.mark_as_not_applicable THEN 'Yes' ELSE 'No' END`,
      },
      { label: 'Submitted On', sql: `TO_CHAR(ed.submitted_on, 'YYYY-MM-DD')` },
      { label: 'Expires On', sql: 'ed.expires_on' },
    ],
    joins: `JOIN employee_documents ed ON ed.employee_id = u.user_id
  AND ed.company_id = u.company_id AND ed.deleted_at IS NULL`,
    where: (query, bind) => {
      const value = query.document_type_id;
      if (value === undefined || value === '') return [];
      const id = Number(value);
      if (!Number.isInteger(id) || id <= 0)
        throw new BadRequestException('document_type_id must be a positive integer');
      return [`ed.document_type_id = ${bind(id)}`];
    },
  },
  referred: {
    title: 'Referred Employees',
    description:
      'Employees who joined through a referral. HRMS keeps no link from a hired candidate to the ' +
      'employee, so the candidate is matched by work or personal email.',
    columns: [
      EMP_ID,
      EMP_NAME,
      DESIGNATION,
      DEPARTMENT,
      DATE_OF_JOINING,
      { label: 'Referred By ID', sql: 'rb.emp_id' },
      {
        label: 'Referred By',
        sql: `NULLIF(TRIM(CONCAT_WS(' ', rbi.first_name, rbi.last_name)), '')`,
      },
    ],
    joins: `JOIN LATERAL (
    SELECT c.referred_by FROM candidates c
    WHERE c.company_id = u.company_id AND c.deleted_at IS NULL AND c.referred_by IS NOT NULL
      AND LOWER(c.email) IN (LOWER(u.email), LOWER(ui.personal_email))
    ORDER BY c.created_at DESC
    LIMIT 1
  ) ref ON TRUE
LEFT JOIN "user" rb ON rb.user_id = ref.referred_by
LEFT JOIN user_info rbi ON rbi.user_id = rb.user_id AND rbi.deleted_at IS NULL`,
  },
} as const satisfies Record<string, EmployeeInfoReport>;

export type EmployeeInfoReportKey = keyof typeof EMPLOYEE_INFO_REPORTS;
export const EMPLOYEE_INFO_MAX_PREVIEW_ROWS = 500;

export function parseInfoReport(value: string): EmployeeInfoReportKey {
  if (!(value in EMPLOYEE_INFO_REPORTS)) {
    throw new BadRequestException(
      `report must be one of: ${Object.keys(EMPLOYEE_INFO_REPORTS).join(', ')}`,
    );
  }
  return value as EmployeeInfoReportKey;
}

export interface EmployeeInfoQueryInput extends EmployeeQueryContext {
  report: EmployeeInfoReportKey;
  query: Record<string, string | undefined>;
  limit?: number;
}

/** Every value is bound; only fixed column, join and condition text is inlined. */
export function buildEmployeeInfoQuery(input: EmployeeInfoQueryInput): {
  sql: string;
  params: unknown[];
} {
  const def: EmployeeInfoReport = EMPLOYEE_INFO_REPORTS[input.report];
  const binder = new ParamBinder();
  const { cte, where } = buildEmployeeWhere(input, binder);
  const extra = def.where?.(input.query, (v) => binder.bind(v)) ?? [];
  const select = def.columns.map((c, i) => `${c.sql} AS c${i}`).join(',\n    ');
  const limit = input.limit !== undefined ? `\nLIMIT ${binder.bind(input.limit)}` : '';

  const sql = `${cte}SELECT
    ${select}
${EMPLOYEE_JOINS}${def.joins ? `\n${def.joins}` : ''}
WHERE ${[...where, ...extra].join('\n  AND ')}
ORDER BY u.emp_id NULLS LAST, u.user_id${limit}`;

  return { sql, params: binder.params };
}

/** Maps a raw `c0..cN` row to the report's labelled columns. */
export function toInfoRow(report: EmployeeInfoReportKey) {
  const labels = EMPLOYEE_INFO_REPORTS[report].columns.map((c) => c.label);
  return (raw: Record<string, unknown>): Record<string, unknown> =>
    Object.fromEntries(labels.map((label, i) => [label, raw[`c${i}`] ?? '']));
}
