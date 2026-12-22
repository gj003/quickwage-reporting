import { PAYROLL_REPORT_PERMISSION } from '../../payroll/dto/payroll-report.dto';

/** Module code stored on income tax report exports, views and schedules. */
export const REPORT_MODULE_INCOME_TAX = 'INCOME_TAX';

/** Same HRMS permission as the other payroll reports (Payroll > Payroll Reports). */
export const INCOME_TAX_REPORT_PERMISSION = PAYROLL_REPORT_PERMISSION;

/** Payroll > Reports > Income Tax Reports, in Keka's order. */
export enum IncomeTaxReportType {
  ANNUAL_HRA = 'annual-hra-report',
  ANNUAL_TAX_DETAILED = 'annual-income-tax-detailed-report',
  ANNUAL_TAX = 'annual-income-tax-report',
  DECLARATION_BREAKUP = 'investment-declaration-breakup-report',
  DECLARATION_DETAILED = 'investment-declaration-detailed-report',
  DECLARATION_SUMMARY = 'investment-declaration-summary-report',
  LENDER_DETAILS = 'lender-details-report',
  MONTHLY_TAX_STATEMENT = 'monthly-income-tax-statement',
  PREVIOUS_EMPLOYMENT = 'previous-employment-report',
  PROOF_SUBMISSION = 'proof-submission-report',
  RENT_LANDLORD = 'rent-paid-landlord-details',
  TAX_ON_LOAN_PERQUISITE = 'tax-on-concessional-loan-perquisite',
  TAX_ON_PERK = 'tax-on-perk-perquisites',
  TAX_SURGE = 'tax-surge-report',
  TDS_OVERRIDES = 'tds-overrides',
}

/** Module code of the Audit Reports (Employee Finance Audit Report). */
export const REPORT_MODULE_PAYROLL_AUDIT = 'PAYROLL_AUDIT';

export enum PayrollAuditReportType {
  EMPLOYEE_FINANCE_AUDIT = 'employee-finance-audit-report',
}
