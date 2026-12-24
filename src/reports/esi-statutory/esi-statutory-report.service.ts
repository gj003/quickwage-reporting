import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import type { DataSource } from 'typeorm';
import type {
  PayrollRunReportDefinition,
  UnavailablePayrollRunReport,
} from '../payroll-run/dto/payroll-run-report-definition.dto';
import { PayrollRunTab } from '../payroll-run/dto/payroll-run-report.dto';
import { PayrollRunReportService } from '../payroll-run/payroll-run-report.service';
import { ReportProviderRegistry } from '../platform/report-provider.registry';
import {
  ESI_STATUTORY_REPORT_PERMISSION,
  REPORT_MODULE_ESI_STATUTORY,
} from './dto/esi-statutory-report.dto';
import {
  ESI_ESTABLISHMENTS_SQL,
  ESI_STATUTORY_REPORT_DEFINITIONS,
} from './esi-statutory-report.definitions';

const PAYROLL_TABS = [
  { id: PayrollRunTab.CONSOLIDATED, label: 'Consolidated' },
  { id: PayrollRunTab.REGULAR, label: 'Regular' },
  { id: PayrollRunTab.OFF_CYCLE, label: 'Off-Cycle' },
];

/** ESI Statutory Forms: the payroll run report engine with the ESI definitions. */
@Injectable()
export class EsiStatutoryReportService extends PayrollRunReportService {
  override readonly module = REPORT_MODULE_ESI_STATUTORY;
  override readonly basePath = 'reports/esi-statutory';
  override readonly permission = ESI_STATUTORY_REPORT_PERMISSION;

  constructor(
    @InjectDataSource() private readonly db: DataSource,
    registry?: ReportProviderRegistry,
  ) {
    super(db, registry);
  }

  protected override get definitions(): ReadonlyMap<string, PayrollRunReportDefinition> {
    return ESI_STATUTORY_REPORT_DEFINITIONS;
  }

  protected override get unavailableReports(): ReadonlyMap<string, UnavailablePayrollRunReport> {
    return new Map();
  }

  /** Payroll run dropdowns plus ESI establishments and the Monthly Return tabs. */
  override async filterOptions(companyId: string) {
    const [options, rows] = await Promise.all([
      super.filterOptions(companyId),
      this.db.query(ESI_ESTABLISHMENTS_SQL, [companyId]) as Promise<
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
      esiEstablishments: [...establishments.values()],
      payrollTabs: PAYROLL_TABS,
    });
  }
}
