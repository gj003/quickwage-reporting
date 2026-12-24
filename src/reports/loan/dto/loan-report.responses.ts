import { runReportResponses } from '../../payroll-run/dto/payroll-run-report.responses';
import { LOAN_REPORT_DEFINITIONS } from '../loan-report.definitions';

export const LoanResponseDTOs = runReportResponses('Loan', LOAN_REPORT_DEFINITIONS.values());
