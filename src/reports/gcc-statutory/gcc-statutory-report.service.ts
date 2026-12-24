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
  GCC_STATUTORY_REPORT_PERMISSION,
  REPORT_MODULE_GCC_STATUTORY,
} from './dto/gcc-statutory-report.dto';
import { GCC_STATUTORY_REPORT_DEFINITIONS } from './gcc-statutory-report.definitions';

/** Statutory Contribution Reports (GCC): DEWS Contribution and Monthly Social Insurance. */
@Injectable()
export class GccStatutoryReportService extends PayrollRunReportService {
  override readonly module = REPORT_MODULE_GCC_STATUTORY;
  override readonly basePath = 'reports/gcc-statutory';
  override readonly permission = GCC_STATUTORY_REPORT_PERMISSION;

  constructor(@InjectDataSource() db: DataSource, registry?: ReportProviderRegistry) {
    super(db, registry);
  }

  protected override get definitions(): ReadonlyMap<string, PayrollRunReportDefinition> {
    return GCC_STATUTORY_REPORT_DEFINITIONS;
  }

  protected override get unavailableReports(): ReadonlyMap<string, UnavailablePayrollRunReport> {
    return new Map();
  }
}
