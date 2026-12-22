import { PAYROLL_REPORT_PERMISSION } from '../../payroll/dto/payroll-report.dto';

/** Module code stored on exports, views and schedules. */
export const REPORT_MODULE_FULL_FINAL_SETTLEMENT = 'FULL_FINAL_SETTLEMENT';

/** Same HRMS permission as the other payroll reports (Payroll > Payroll Reports). */
export const FULL_FINAL_SETTLEMENT_REPORT_PERMISSION = PAYROLL_REPORT_PERMISSION;

/** Payroll > Reports > Full and Final Settlement. */
export enum FullFinalSettlementReportType {
  EMPLOYEE_SETTLEMENT = 'employee-full-final-settlement-report',
}
