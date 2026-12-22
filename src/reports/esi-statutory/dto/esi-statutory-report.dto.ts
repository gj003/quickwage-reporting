import { PAYROLL_REPORT_PERMISSION } from '../../payroll/dto/payroll-report.dto';

/** Module code stored on ESI statutory form exports, views and schedules. */
export const REPORT_MODULE_ESI_STATUTORY = 'ESI_STATUTORY';

/** Same HRMS permission as the other payroll reports (Payroll > Payroll Reports). */
export const ESI_STATUTORY_REPORT_PERMISSION = PAYROLL_REPORT_PERMISSION;

/** Payroll > Reports > ESI Statutory Forms, in Keka's order. */
export enum EsiStatutoryReportType {
  CONTRIBUTION_REGISTER = 'contribution-register-form-5',
  MONTHLY_RETURN = 'esi-monthly-return-electronic',
  MONTHLY_STATEMENT = 'esi-monthly-statement',
  OVERRIDES = 'esi-overrides',
  SUMMARY = 'esi-summary-report',
}
