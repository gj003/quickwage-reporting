import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import type { DataSource } from 'typeorm';
import type {
  PayrollRunReportDefinition,
  UnavailablePayrollRunReport,
} from '../payroll-run/dto/payroll-run-report-definition.dto';
import { PayrollRunReportService } from '../payroll-run/payroll-run-report.service';
import { ReportProviderRegistry } from '../platform/report-provider.registry';
import {
  FULL_FINAL_SETTLEMENT_REPORT_PERMISSION,
  REPORT_MODULE_FULL_FINAL_SETTLEMENT,
} from './dto/full-final-settlement-report.dto';
import { FULL_FINAL_SETTLEMENT_REPORT_DEFINITIONS } from './full-final-settlement-report.definitions';

/** Full and Final Settlement: Employee Full and Final Settlement Report. */
@Injectable()
export class FullFinalSettlementReportService extends PayrollRunReportService {
  override readonly module = REPORT_MODULE_FULL_FINAL_SETTLEMENT;
  override readonly basePath = 'reports/full-final-settlement';
  override readonly permission = FULL_FINAL_SETTLEMENT_REPORT_PERMISSION;

  constructor(@InjectDataSource() db: DataSource, registry?: ReportProviderRegistry) {
    super(db, registry);
  }

  protected override get definitions(): ReadonlyMap<string, PayrollRunReportDefinition> {
    return FULL_FINAL_SETTLEMENT_REPORT_DEFINITIONS;
  }

  protected override get unavailableReports(): ReadonlyMap<string, UnavailablePayrollRunReport> {
    return new Map();
  }
}
