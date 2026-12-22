import { PAYROLL_REPORT_PERMISSION } from '../../payroll/dto/payroll-report.dto';

/** Module code stored on exports, views and schedules. */
export const REPORT_MODULE_GCC_STATUTORY = 'GCC_STATUTORY';

/** Same HRMS permission as the other payroll reports (Payroll > Payroll Reports). */
export const GCC_STATUTORY_REPORT_PERMISSION = PAYROLL_REPORT_PERMISSION;

/** Payroll > Reports > Statutory Contribution Reports (GCC), in Keka's order. */
export enum GccStatutoryReportType {
  DEWS_CONTRIBUTION = 'dews-contribution-report',
  MONTHLY_CONTRIBUTION = 'monthly-contribution-report',
}
