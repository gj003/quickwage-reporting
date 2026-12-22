import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { Logger, NotImplementedException } from '@nestjs/common';
import { ReportScheduleFrequency } from '../platform/dto/report-schedule.dto';
import { fakeDatabase, type FakeDatabase } from '../platform/fake-database.testspec';
import { ReportSavedViewService } from '../platform/report-saved-view.service';
import { ReportScheduleService } from '../platform/report-schedule.service';
import { IncomeTaxReportType as T, PayrollAuditReportType } from './dto/income-tax-report.dto';
import { IncomeTaxResponseDTOs } from './dto/income-tax-report.responses';
import { claimTotals, hraExempted, regimeOf } from './income-tax-report.amounts';
import { IncomeTaxReportService, PayrollAuditReportService } from './income-tax-report.service';
import { emptyAmounts } from '../payroll-run/payroll-run-report.amounts';
import type { RunRowData } from '../payroll-run/dto/payroll-run-report-definition.dto';

vi.mock('../../database/entity-mapping', () => ({ allEntities: [], entityMapping: {} }));

const COMPANY = '22222222-2222-4222-8222-222222222222';
const OWNER = { company_id: COMPANY, user_id: '11111111-1111-4111-8111-111111111111' };
const TARUN = 'aaaaaaaa-1111-4111-8111-111111111111';
const PAY_GROUP = '33333333-3333-4333-8333-333333333333';
const FY = { pay_group_ids: PAY_GROUP, financial_year: '2026-2027' };
const user = (user_id: string, first: string) => ({
  user_id,
  company_id: COMPANY,
  emp_id: first.slice(0, 3),
  email: `${first.toLowerCase()}@example.com`,
  isActive: true,
  active_status: 'ACTIVE',
  user_info: { first_name: first, last_name: 'Test' },
});
const row = (src: Record<string, unknown>) =>
  ({
    src,
    a: emptyAmounts(),
    b: emptyAmounts(),
    filters: {},
    joined: null,
    exited: null,
    inMonth: emptyAmounts,
  }) as unknown as RunRowData;

describe('IncomeTaxReportService', () => {
  const service = new IncomeTaxReportService({} as never);
  beforeAll(() => Logger.overrideLogger(false));

  it('lists Keka’s 15 income tax reports; 3 without HRMS data are unavailable', () => {
    const catalog = service.catalog({ page: 1, limit: 50, skip: 0 } as never);
    expect(catalog.total).toBe(15);
    expect(catalog.list.filter((r) => !r.available).map((r) => r.title)).toEqual([
      'Tax On Interest free or Concessional Loan Perquisite',
      'Tax On Perk/Perquisites',
      'Tax Surge Report',
    ]);
    expect(service.reports()).toHaveLength(12);
    expect(() => service.assertAvailable(T.TAX_ON_PERK)).toThrow(NotImplementedException);
    expect(Object.keys(IncomeTaxResponseDTOs)).toHaveLength(13);
  });

  it('asks for Keka’s required filters', async () => {
    await expect(
      service.validateSelection(T.ANNUAL_TAX, { pay_group_ids: PAY_GROUP }),
    ).rejects.toThrow('Please select Financial Year and click run to view the report');
    await expect(
      service.validateSelection(T.MONTHLY_TAX_STATEMENT, {
        pay_group_ids: PAY_GROUP,
        year: '2026',
      }),
    ).rejects.toThrow('Please select Month and click run');
    await expect(
      service.validateSelection(T.ANNUAL_HRA, { ...FY, proof_submission_status: 'PENDING' }),
    ).rejects.toThrow('does not support filter(s): proof_submission_status');
    expect(
      (
        await service.validateSelection(T.PROOF_SUBMISSION, {
          ...FY,
          proof_submission_status: 'PENDING',
        })
      ).filters,
    ).toEqual({ ...FY, proof_submission_status: 'PENDING' });
  });

  it('audit report: legal entity and date range, a download that cannot be scheduled', async () => {
    const audit = new PayrollAuditReportService({} as never);
    expect(audit.reports()).toEqual([
      expect.objectContaining({
        type: PayrollAuditReportType.EMPLOYEE_FINANCE_AUDIT,
        schedulable: false,
      }),
    ]);
    await expect(
      audit.validateSelection(PayrollAuditReportType.EMPLOYEE_FINANCE_AUDIT, {}),
    ).rejects.toThrow(
      'Please select Legal entity, Date Range and click Run to download the report',
    );
  });
});

describe('income tax figures', () => {
  it('regime: the employee’s choice, else the payroll snapshot, else new', () => {
    expect(regimeOf(row({}))).toBe('NEW');
    expect(
      regimeOf(
        row({
          calcs: [
            { period: 1, calculation_json: { taxAndStat: { incomeTax: { regime: 'OLD' } } } },
          ],
        }),
      ),
    ).toBe('OLD');
    expect(
      regimeOf(
        row({
          decls: [
            { key: 'tax_regime_selection', status: 'SUBMITTED', details: { taxRegime: 'NEW' } },
          ],
        }),
      ),
    ).toBe('NEW');
  });

  it('claims ignore drafts; approved counts only once approved, rejected never', () => {
    const totals = claimTotals(
      row({
        decls: [
          {
            key: 'chapter_via_80c',
            section: '80C',
            declared: 100,
            approved: 60,
            status: 'APPROVED',
            proofs: 1,
          },
          {
            key: 'chapter_via_80c',
            section: '80C',
            declared: 50,
            approved: 50,
            status: 'REJECTED',
          },
          { key: 'chapter_via_80c', section: '80C', declared: 999, status: 'DRAFT' },
          { key: 'tax_regime_selection', declared: 0, status: 'SUBMITTED' },
          { key: 'other_deduction_80d', section: '80D', declared: 30, status: 'SUBMITTED' },
        ],
      }),
    );
    expect(totals).toEqual({
      requested: 180,
      approved: 60,
      rejected: 50,
      pending: 30,
      documents: 1,
    });
  });

  it('HRA exemption: least of HRA, rent - 10% basic and 40% basic (non-metro), old regime only', () => {
    const src = {
      calcs: [
        {
          period: 1,
          component_breakup: [
            { component_code: 'BASIC', amount: 100000 },
            { component_code: 'HRA', amount: 50000 },
          ],
          calculation_json: { taxAndStat: { incomeTax: { regime: 'OLD' } } },
        },
      ],
      decls: [
        {
          key: 'house_property_rented',
          status: 'APPROVED',
          declared: 60000,
          approved: 60000,
          details: { rentalPeriod: { fromMonth: 4, toMonth: 9 }, address: { city: 'Pune' } },
        },
      ],
    };
    // 6 months: HRA 25000, rent 60000 - 5000 = 55000, 40% of 50000 = 20000.
    expect(hraExempted(row(src))).toBe(20000);
    const metro = structuredClone(src);
    metro.decls[0].details.address.city = 'Mumbai';
    expect(hraExempted(row(metro))).toBe(25000);
    const newRegime = structuredClone(src);
    newRegime.calcs[0].calculation_json.taxAndStat.incomeTax.regime = 'NEW';
    expect(hraExempted(row(newRegime))).toBe(0);
  });
});

describe('income tax reports on the shared views and schedules', () => {
  let db: FakeDatabase;
  let schedules: ReportScheduleService;
  let views: ReportSavedViewService;
  const incomeTax = new IncomeTaxReportService({} as never);

  beforeAll(() => Logger.overrideLogger(false));
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-18T04:30:00Z'));
    db = fakeDatabase({ UserEntity: [user(OWNER.user_id, 'Shin'), user(TARUN, 'Tarun')] });
    views = new ReportSavedViewService(db as never);
    schedules = new ReportScheduleService(db as never, views);
  });
  afterEach(() => vi.useRealTimers());

  it('Create a Schedule lists the 12 runnable income tax reports', async () => {
    expect(schedules.options(incomeTax).reports).toHaveLength(12);
    const schedule = await schedules.create(incomeTax, OWNER, {
      report_type: T.TDS_OVERRIDES,
      name: 'TDS overrides - Weekly',
      frequency: ReportScheduleFrequency.WEEKLY,
      days_of_week: [1],
      run_time: '09:00',
      time_zone: 'Asia/Kolkata',
      recipient_user_ids: [TARUN],
      email_subject: 'TDS overrides',
      filters: FY,
    } as never);
    expect(schedule).toMatchObject({ report_type: T.TDS_OVERRIDES, filters: FY });
  });

  it('saves a view, renames it and sets it as default', async () => {
    const view = await views.create(incomeTax, OWNER, {
      report_type: T.ANNUAL_TAX,
      name: 'Tax payable',
      filters: FY,
      columns: ['employee_number', 'total_tax_liability', 'total_tax_payable'],
    });
    const renamed = await views.update(incomeTax, OWNER, view.report_saved_view_id, {
      name: 'Tax payable FY 26-27',
      is_default: true,
    });
    expect(renamed).toMatchObject({ name: 'Tax payable FY 26-27', is_default: true });
  });
});
