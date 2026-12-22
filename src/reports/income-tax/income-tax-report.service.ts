import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import type { DataSource } from 'typeorm';
import type {
  PayrollRunReportDefinition,
  UnavailablePayrollRunReport,
} from '../payroll-run/dto/payroll-run-report-definition.dto';
import { ReportProviderRegistry } from '../platform/report-provider.registry';
import { PayrollRunReportService } from '../payroll-run/payroll-run-report.service';
import {
  INCOME_TAX_REPORT_PERMISSION,
  REPORT_MODULE_INCOME_TAX,
  REPORT_MODULE_PAYROLL_AUDIT,
} from './dto/income-tax-report.dto';
import {
  INCOME_TAX_REPORT_DEFINITIONS,
  PAYROLL_AUDIT_REPORT_DEFINITIONS,
  UNAVAILABLE_INCOME_TAX_REPORTS,
} from './income-tax-report.definitions';

/** Proof Submission Status dropdown. */
const PROOF_STATUSES = [
  { id: 'PENDING', label: 'Pending' },
  { id: 'COMPLETED', label: 'Completed' },
];

const LEGAL_ENTITIES_SQL = `
SELECT legal_entity_id::text AS id,
  COALESCE(NULLIF(TRIM(registered_company_name), ''), legal_entity_code) AS label
FROM legal_entity
WHERE organization_id = $1::uuid AND deleted_at IS NULL
ORDER BY 2`;

/**
 * Income Tax Reports: the payroll run report engine with the income tax
 * definitions (declarations, payroll tax snapshot, TDS overrides).
 */
@Injectable()
export class IncomeTaxReportService extends PayrollRunReportService {
  override readonly module = REPORT_MODULE_INCOME_TAX;
  override readonly basePath = 'reports/income-tax';
  override readonly permission = INCOME_TAX_REPORT_PERMISSION;

  constructor(@InjectDataSource() dataSource: DataSource, registry?: ReportProviderRegistry) {
    super(dataSource, registry);
  }

  protected override get definitions(): ReadonlyMap<string, PayrollRunReportDefinition> {
    return INCOME_TAX_REPORT_DEFINITIONS;
  }

  protected override get unavailableReports(): ReadonlyMap<string, UnavailablePayrollRunReport> {
    return UNAVAILABLE_INCOME_TAX_REPORTS;
  }

  override async filterOptions(companyId: string) {
    const options = await super.filterOptions(companyId);
    return Object.assign(options, { proofSubmissionStatuses: PROOF_STATUSES });
  }
}

/** Audit Reports: Employee Finance Audit Report (a download, as in Keka). */
@Injectable()
export class PayrollAuditReportService extends PayrollRunReportService {
  override readonly module = REPORT_MODULE_PAYROLL_AUDIT;
  override readonly basePath = 'reports/payroll-audit';
  override readonly permission = INCOME_TAX_REPORT_PERMISSION;

  constructor(
    @InjectDataSource() private readonly db: DataSource,
    registry?: ReportProviderRegistry,
  ) {
    super(db, registry);
  }

  protected override get definitions(): ReadonlyMap<string, PayrollRunReportDefinition> {
    return PAYROLL_AUDIT_REPORT_DEFINITIONS;
  }

  protected override get unavailableReports(): ReadonlyMap<string, UnavailablePayrollRunReport> {
    return new Map();
  }

  /** Legal Entity and Date Range dropdowns. */
  async auditFilterOptions(companyId: string) {
    const [options, legalEntities] = await Promise.all([
      super.filterOptions(companyId),
      this.db.query(LEGAL_ENTITIES_SQL, [companyId]) as Promise<{ id: string; label: string }[]>,
    ]);
    return { legalEntities, datePresets: options.datePresets };
  }
}
