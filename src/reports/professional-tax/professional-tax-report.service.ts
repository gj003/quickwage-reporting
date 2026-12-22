import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import type { DataSource } from 'typeorm';
import type {
  PayrollRunReportDefinition,
  UnavailablePayrollRunReport,
} from '../payroll-run/dto/payroll-run-report-definition.dto';
import type { PayrollRunReportFiltersDTO } from '../payroll-run/dto/payroll-run-report.dto';
import {
  buildRunQuery,
  parseRunFilters,
  runFiltersForStorage,
} from '../payroll-run/payroll-run-report.query';
import { PayrollRunReportService } from '../payroll-run/payroll-run-report.service';
import { ReportProviderRegistry } from '../platform/report-provider.registry';
import {
  LwfReportType,
  PROFESSIONAL_TAX_REPORT_PERMISSION,
  REPORT_MODULE_LWF_STATUTORY,
  REPORT_MODULE_PROFESSIONAL_TAX,
} from './dto/professional-tax-report.dto';
import {
  LWF_REPORT_DEFINITIONS,
  MONTH_CODES,
  PROFESSIONAL_TAX_REPORT_DEFINITIONS,
  STATE_OPTIONS_SQL,
  lwfFormLabel,
} from './professional-tax-report.definitions';

type Option = { id: string; label: string; pay_group_ids: string[] };

/** State / establishment dropdowns, each with the pay groups it applies to. */
async function stateOptions(db: DataSource, companyId: string) {
  const rows = (await db.query(STATE_OPTIONS_SQL, [companyId])) as {
    kind: 'ptStates' | 'ptEstablishments' | 'lwfStates';
    id: string;
    pay_group_id: string | null;
  }[];
  const out: Record<string, Map<string, Option>> = {
    ptStates: new Map(),
    ptEstablishments: new Map(),
    lwfStates: new Map(),
  };
  for (const row of rows) {
    const entry = out[row.kind].get(row.id) ?? { id: row.id, label: row.id, pay_group_ids: [] };
    if (row.pay_group_id && !entry.pay_group_ids.includes(row.pay_group_id))
      entry.pay_group_ids.push(row.pay_group_id);
    out[row.kind].set(row.id, entry);
  }
  return Object.fromEntries(Object.entries(out).map(([k, v]) => [k, [...v.values()]]));
}

/** Professional Tax Reports: PT Monthly Statement, PT Overrides, PT State Wise (Form 5). */
@Injectable()
export class ProfessionalTaxReportService extends PayrollRunReportService {
  override readonly module = REPORT_MODULE_PROFESSIONAL_TAX;
  override readonly basePath = 'reports/professional-tax';
  override readonly permission = PROFESSIONAL_TAX_REPORT_PERMISSION;

  constructor(
    @InjectDataSource() private readonly db: DataSource,
    registry?: ReportProviderRegistry,
  ) {
    super(db, registry);
  }

  protected override get definitions(): ReadonlyMap<string, PayrollRunReportDefinition> {
    return PROFESSIONAL_TAX_REPORT_DEFINITIONS;
  }

  protected override get unavailableReports(): ReadonlyMap<string, UnavailablePayrollRunReport> {
    return new Map();
  }

  /** Payroll run dropdowns plus PT states (`ptStates`) and establishments (`ptEstablishments`). */
  override async filterOptions(companyId: string) {
    const [options, states] = await Promise.all([
      super.filterOptions(companyId),
      stateOptions(this.db, companyId),
    ]);
    return Object.assign(options, {
      ptStates: states.ptStates,
      ptEstablishments: states.ptEstablishments,
    });
  }
}

/** LWF Statutory Forms: the contribution forms of a state. */
@Injectable()
export class LwfReportService extends PayrollRunReportService {
  override readonly module = REPORT_MODULE_LWF_STATUTORY;
  override readonly basePath = 'reports/lwf-statutory';
  override readonly permission = PROFESSIONAL_TAX_REPORT_PERMISSION;

  constructor(
    @InjectDataSource() private readonly lwfDb: DataSource,
    registry?: ReportProviderRegistry,
  ) {
    super(lwfDb, registry);
  }

  protected override get definitions(): ReadonlyMap<string, PayrollRunReportDefinition> {
    return LWF_REPORT_DEFINITIONS;
  }

  protected override get unavailableReports(): ReadonlyMap<string, UnavailablePayrollRunReport> {
    return new Map();
  }

  /** Payroll run dropdowns plus LWF states (`lwfStates`). */
  override async filterOptions(companyId: string) {
    const [options, states] = await Promise.all([
      super.filterOptions(companyId),
      stateOptions(this.lwfDb, companyId),
    ]);
    return Object.assign(options, { lwfStates: states.lwfStates });
  }

  /**
   * Keka's form list ("LWF contribution form for the month of June"): the
   * months of the year with LWF deducted in the state, each with the filters
   * that run or download that month's form.
   */
  async forms(companyId: string, dto: PayrollRunReportFiltersDTO) {
    const definition = this.definition(LwfReportType.CONTRIBUTION_FORM);
    // The whole year: the list is built before a month is picked.
    const yearOnly = Object.assign(Object.create(null) as PayrollRunReportFiltersDTO, dto, {
      month: undefined,
    });
    const filters = parseRunFilters(definition, yearOnly);
    const query = buildRunQuery(definition, companyId, filters);
    const raws = (await this.lwfDb.query(query.rows.sql, query.rows.params)) as {
      __src: { payroll_year: number; payroll_month: number };
    }[];
    const months = new Map<number, { year: number; month: number }>();
    for (const { __src: src } of raws)
      months.set(src.payroll_year * 12 + src.payroll_month, {
        year: Number(src.payroll_year),
        month: Number(src.payroll_month),
      });
    const stored = runFiltersForStorage(yearOnly);
    return {
      state: filters.states.join(', '),
      title: `Labour Welfare Fund Contribution Form for ${filters.states.join(', ')}`,
      list: [...months.entries()]
        .sort(([a], [b]) => a - b)
        .map(([, p]) => ({
          year: String(p.year),
          month: MONTH_CODES[p.month - 1],
          label: lwfFormLabel(p.month),
          filters: { ...stored, year: String(p.year), month: MONTH_CODES[p.month - 1] },
        })),
    };
  }
}
