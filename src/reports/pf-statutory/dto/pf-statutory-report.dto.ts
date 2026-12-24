import { PAYROLL_REPORT_PERMISSION } from '../../payroll/dto/payroll-report.dto';

/** Module code stored on PF statutory form exports, views and schedules. */
export const REPORT_MODULE_PF_STATUTORY = 'PF_STATUTORY';

/** Same HRMS permission as the other payroll reports (Payroll > Payroll Reports). */
export const PF_STATUTORY_REPORT_PERMISSION = PAYROLL_REPORT_PERMISSION;

/** Payroll > Reports > PF Statutory Forms, in Keka's order. */
export enum PfStatutoryReportType {
  AADHAAR_SUBMISSION = 'aadhaar-submission-form',
  ADMIN_CHARGES = 'pf-admin-charges-report',
  ARREAR = 'pf-arrear-report',
  FORM_6A = 'pf-contribution-card-form-6a',
  FORM_3A = 'pf-employee-wise-contribution-form-3a',
  EXIT_BULK_UPLOAD = 'pf-exit-employees-bulk-upload-form',
  FORM_10 = 'pf-exits-statement-form-10',
  FORM_5 = 'pf-joinee-statement-form-5',
  ECR = 'pf-monthly-electronic-return',
  FORM_12A = 'pf-monthly-statement-form-12a',
  JOINEE_BULK_UPLOAD = 'pf-new-joinees-bulk-upload-form',
  REMITTANCE = 'pf-remittance-report',
  SUMMARY = 'pf-summary-report',
}
