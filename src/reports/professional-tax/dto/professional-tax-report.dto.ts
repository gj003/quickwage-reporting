import { PAYROLL_REPORT_PERMISSION } from '../../payroll/dto/payroll-report.dto';

/** Module codes stored on exports, views and schedules. */
export const REPORT_MODULE_PROFESSIONAL_TAX = 'PROFESSIONAL_TAX';
export const REPORT_MODULE_LWF_STATUTORY = 'LWF_STATUTORY';

/** Same HRMS permission as the other payroll reports (Payroll > Payroll Reports). */
export const PROFESSIONAL_TAX_REPORT_PERMISSION = PAYROLL_REPORT_PERMISSION;

/** Payroll > Reports > Professional Tax Reports, in Keka's order. */
export enum ProfessionalTaxReportType {
  MONTHLY_STATEMENT = 'pt-monthly-statement',
  OVERRIDES = 'pt-override-report',
  STATE_WISE = 'pt-state-wise-report',
}

/** Payroll > Reports > LWF Statutory Forms. */
export enum LwfReportType {
  CONTRIBUTION_FORM = 'lwf-contribution-form',
}
