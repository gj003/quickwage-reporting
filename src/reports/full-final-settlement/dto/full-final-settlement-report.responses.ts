import { runReportResponses } from '../../payroll-run/dto/payroll-run-report.responses';
import { FULL_FINAL_SETTLEMENT_REPORT_DEFINITIONS } from '../full-final-settlement-report.definitions';

export const FullFinalSettlementResponseDTOs = runReportResponses(
  'FullFinalSettlement',
  FULL_FINAL_SETTLEMENT_REPORT_DEFINITIONS.values(),
);
