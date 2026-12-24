import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import type { DataSource } from 'typeorm';
import { PayrollDatePreset } from '../payroll/dto/payroll-report.dto';
import type {
  PayrollRunReportDefinition,
  UnavailablePayrollRunReport,
} from '../payroll-run/dto/payroll-run-report-definition.dto';
import { EcrFileType, PayrollRunTab } from '../payroll-run/dto/payroll-run-report.dto';
import { PayrollRunReportService } from '../payroll-run/payroll-run-report.service';
import { ReportProviderRegistry } from '../platform/report-provider.registry';
import {
  PF_STATUTORY_REPORT_PERMISSION,
  REPORT_MODULE_PF_STATUTORY,
} from './dto/pf-statutory-report.dto';
import {
  PF_ESTABLISHMENTS_SQL,
  PF_STATUTORY_REPORT_DEFINITIONS,
} from './pf-statutory-report.definitions';

/** Exit Date / Date Of Joining presets, as Keka offers them on the bulk upload forms. */
const DATE_PRESETS = [
  { id: PayrollDatePreset.LAST_7_DAYS, label: 'Last 7 days' },
  { id: PayrollDatePreset.LAST_14_DAYS, label: 'Last 14 days' },
  { id: PayrollDatePreset.LAST_30_DAYS, label: 'Last 30 days' },
  { id: PayrollDatePreset.CUSTOM, label: 'Custom Range' },
];
const ECR_FILE_TYPES = [
  { id: EcrFileType.ECR_V2, label: 'ECR V2' },
  { id: EcrFileType.ARREAR_ECR, label: 'Arrear ECR' },
];
const PAYROLL_TABS = [
  { id: PayrollRunTab.CONSOLIDATED, label: 'Consolidated' },
  { id: PayrollRunTab.REGULAR, label: 'Regular' },
  { id: PayrollRunTab.OFF_CYCLE, label: 'Off-Cycle' },
];

/** PF Statutory Forms: the payroll run report engine with the PF definitions. */
@Injectable()
export class PfStatutoryReportService extends PayrollRunReportService {
  override readonly module = REPORT_MODULE_PF_STATUTORY;
  override readonly basePath = 'reports/pf-statutory';
  override readonly permission = PF_STATUTORY_REPORT_PERMISSION;

  constructor(
    @InjectDataSource() private readonly db: DataSource,
    registry?: ReportProviderRegistry,
  ) {
    super(db, registry);
  }

  protected override get definitions(): ReadonlyMap<string, PayrollRunReportDefinition> {
    return PF_STATUTORY_REPORT_DEFINITIONS;
  }

  protected override get unavailableReports(): ReadonlyMap<string, UnavailablePayrollRunReport> {
    return new Map();
  }

  /** Payroll run dropdowns plus PF establishments, ECR file types, tabs and Keka's date presets. */
  override async filterOptions(companyId: string) {
    const [options, rows] = await Promise.all([
      super.filterOptions(companyId),
      this.db.query(PF_ESTABLISHMENTS_SQL, [companyId]) as Promise<
        { id: string; pay_group_id: string | null }[]
      >,
    ]);
    const establishments = new Map<
      string,
      { id: string; label: string; pay_group_ids: string[] }
    >();
    for (const row of rows) {
      const entry = establishments.get(row.id) ?? { id: row.id, label: row.id, pay_group_ids: [] };
      if (row.pay_group_id && !entry.pay_group_ids.includes(row.pay_group_id))
        entry.pay_group_ids.push(row.pay_group_id);
      establishments.set(row.id, entry);
    }
    return Object.assign(options, {
      datePresets: DATE_PRESETS,
      pfEstablishments: [...establishments.values()],
      ecrFileTypes: ECR_FILE_TYPES,
      payrollTabs: PAYROLL_TABS,
    });
  }
}
