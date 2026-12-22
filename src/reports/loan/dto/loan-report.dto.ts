import { PAYROLL_REPORT_PERMISSION } from '../../payroll/dto/payroll-report.dto';

/** Module code stored on exports, views and schedules. */
export const REPORT_MODULE_LOAN = 'LOAN';

/** Same HRMS permission as the other payroll reports (Payroll > Payroll Reports). */
export const LOAN_REPORT_PERMISSION = PAYROLL_REPORT_PERMISSION;

/** Payroll > Reports > Loan Reports, in Keka's order. */
export enum LoanReportType {
  REQUESTS = 'loan-request-report',
  STATUS = 'loan-status-report',
  MONTHLY_EMI = 'monthly-loan-emi-report',
  OUTSTANDING = 'outstanding-loan-report',
}

/**
 * Loan Category dropdown. HRMS's loan ledger (`loan`) holds salary advance
 * withdrawals and repayments only, without categories.
 */
export const LOAN_CATEGORIES = [{ id: 'SALARY_ADVANCE', label: 'Salary Advance' }] as const;
