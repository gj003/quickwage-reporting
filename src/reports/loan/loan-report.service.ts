import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import type { DataSource } from 'typeorm';
import { PayrollDatePreset } from '../payroll/dto/payroll-report.dto';
import type {
  PayrollRunReportDefinition,
  UnavailablePayrollRunReport,
} from '../payroll-run/dto/payroll-run-report-definition.dto';
import { PayrollRunReportService } from '../payroll-run/payroll-run-report.service';
import { ReportProviderRegistry } from '../platform/report-provider.registry';
import { LOAN_CATEGORIES, LOAN_REPORT_PERMISSION, REPORT_MODULE_LOAN } from './dto/loan-report.dto';
import { LOAN_REPORT_DEFINITIONS } from './loan-report.definitions';

/** Date Range presets of the Loan Request / Loan Status filters. */
const DATE_PRESETS = [
  { id: PayrollDatePreset.LAST_7_DAYS, label: 'Last 7 days' },
  { id: PayrollDatePreset.LAST_14_DAYS, label: 'Last 14 days' },
  { id: PayrollDatePreset.LAST_30_DAYS, label: 'Last 30 days' },
  { id: PayrollDatePreset.CUSTOM, label: 'Custom Range' },
];

/** Loan Reports: Loan Request, Loan Status, Monthly Loan EMI and Outstanding Loan. */
@Injectable()
export class LoanReportService extends PayrollRunReportService {
  override readonly module = REPORT_MODULE_LOAN;
  override readonly basePath = 'reports/loans';
  override readonly permission = LOAN_REPORT_PERMISSION;

  constructor(@InjectDataSource() db: DataSource, registry?: ReportProviderRegistry) {
    super(db, registry);
  }

  protected override get definitions(): ReadonlyMap<string, PayrollRunReportDefinition> {
    return LOAN_REPORT_DEFINITIONS;
  }

  protected override get unavailableReports(): ReadonlyMap<string, UnavailablePayrollRunReport> {
    return new Map();
  }

  /** Adds the Loan Category dropdown and the Date Range presets. */
  override async filterOptions(companyId: string) {
    const options = await super.filterOptions(companyId);
    return Object.assign(options, {
      loanCategories: LOAN_CATEGORIES.map((category) => ({ ...category })),
      datePresets: DATE_PRESETS,
    });
  }
}
