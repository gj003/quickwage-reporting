import { runReportResponses } from '../../payroll-run/dto/payroll-run-report.responses';
import { GCC_STATUTORY_REPORT_DEFINITIONS } from '../gcc-statutory-report.definitions';

export const GccStatutoryResponseDTOs = runReportResponses(
  'GccStatutory',
  GCC_STATUTORY_REPORT_DEFINITIONS.values(),
);
