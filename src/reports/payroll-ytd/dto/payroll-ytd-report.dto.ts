import { PAYROLL_REPORT_PERMISSION } from '../../payroll/dto/payroll-report.dto';
import { runPageResponse } from '../../payroll-run/dto/payroll-run-report.dto';

/** Module code stored on YTD report exports, views and schedules. */
export const REPORT_MODULE_PAYROLL_YTD = 'PAYROLL_YTD';

/** Same HRMS permission as the other payroll reports (Payroll > Payroll Reports). */
export const PAYROLL_YTD_REPORT_PERMISSION = PAYROLL_REPORT_PERMISSION;

/** Payroll > Reports > YTD Reports, in Keka's order. */
export enum PayrollYtdReportType {
  GROSS = 'gross-ytd-report',
  PF = 'pf-ytd-report',
  SALARY = 'salary-ytd-report',
  TDS = 'tds-ytd-report',
  MONTH_ON_MONTH = 'month-on-month-ytd-report',
}

const BASE = [
  'employee_number',
  'employee_name',
  'employee_user_id',
  'date_of_joining',
  'pay_group',
  'employment_status',
  'worker_type',
  'job_title',
  'department',
  'sub_department',
  'location',
  'business_unit',
  'cost_center',
] as const;

/** Standard column keys per report (month columns are added per range). */
export const PAYROLL_YTD_ROW_KEYS: Record<PayrollYtdReportType, readonly string[]> = {
  [PayrollYtdReportType.GROSS]: [...BASE, 'gross_total'],
  [PayrollYtdReportType.PF]: [...BASE, 'pf_employee_total', 'pf_employer_total'],
  [PayrollYtdReportType.SALARY]: [
    ...BASE,
    'pf_employee',
    'pf_employer',
    'total_income_tax',
    'details',
  ],
  [PayrollYtdReportType.TDS]: [...BASE, 'total_tds'],
  [PayrollYtdReportType.MONTH_ON_MONTH]: [
    ...BASE,
    'pan_number',
    'uan',
    'payment_mode',
    'bank_name',
    'account_number',
    'ifsc_code',
    'payroll_month',
    'payable_units',
    'gross_total',
    'other_earnings',
    'one_time_payments',
    'arrears',
    'gross_a',
    'pf_employee',
    'pf_employer',
    'esi_employee',
    'professional_tax',
    'lwf_employee',
    'total_contributions_b',
    'total_income_tax',
    'one_time_deductions',
    'loan_recovery',
    'asset_recovery',
    'total_deductions_c',
    'bonus',
    'overtime',
    'cash_advance_d',
    'settlement_against_advance_e',
    'total_reimbursements_f',
    'total_net_pay',
  ],
};

const COMPONENT_NOTE =
  'Earning salary components of the company appear as extra keys `comp_<code>` (e.g. comp_basic), listed by GET /reports/payroll-ytd/{type}/columns.';
const MONTH_EXAMPLES = {
  jan_2026: {
    example: 52000,
    description: 'One key per month of the From / To range: <mon>_<yyyy>, heading "jan 2026".',
  },
  jan_2026_pf_employee: {
    example: 1800,
    description:
      'Per month of the range: <mon>_<yyyy>_pf_employee, heading "jan 2026 PF Employee".',
  },
  jan_2026_pf_employer: {
    example: 1800,
    description:
      'Per month of the range: <mon>_<yyyy>_pf_employer, heading "jan 2026 PF Employer".',
  },
};
const EXTRA = {
  gross_total: { example: 208000, description: 'Gross pay of the range (finalized payroll).' },
  pf_employee_total: { example: 7200 },
  pf_employer_total: { example: 7200 },
  total_tds: { example: 12000, description: 'Income tax (TDS) withheld in the range.' },
  ...MONTH_EXAMPLES,
};

const T = PayrollYtdReportType;
export const PayrollYtdResponseDTOs = {
  [T.GROSS]: runPageResponse(
    'GrossYtd',
    [...PAYROLL_YTD_ROW_KEYS[T.GROSS], 'jan_2026'],
    undefined,
    false,
    EXTRA,
  ),
  [T.PF]: runPageResponse(
    'PfYtd',
    [...PAYROLL_YTD_ROW_KEYS[T.PF], 'jan_2026_pf_employee', 'jan_2026_pf_employer'],
    undefined,
    false,
    EXTRA,
  ),
  [T.SALARY]: runPageResponse(
    'SalaryYtd',
    PAYROLL_YTD_ROW_KEYS[T.SALARY],
    COMPONENT_NOTE,
    false,
    EXTRA,
  ),
  [T.TDS]: runPageResponse(
    'TdsYtd',
    [...PAYROLL_YTD_ROW_KEYS[T.TDS], 'jan_2026'],
    undefined,
    false,
    EXTRA,
  ),
  [T.MONTH_ON_MONTH]: runPageResponse(
    'MonthOnMonthYtd',
    PAYROLL_YTD_ROW_KEYS[T.MONTH_ON_MONTH],
    COMPONENT_NOTE,
    false,
    EXTRA,
  ),
};
