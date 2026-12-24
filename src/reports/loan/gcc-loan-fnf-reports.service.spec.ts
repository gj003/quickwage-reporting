import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { Logger } from '@nestjs/common';
import { ReportScheduleFrequency } from '../platform/dto/report-schedule.dto';
import { fakeDatabase, type FakeDatabase } from '../platform/fake-database.testspec';
import { ReportSavedViewService } from '../platform/report-saved-view.service';
import { ReportScheduleService } from '../platform/report-schedule.service';
import { FullFinalSettlementReportType as F } from '../full-final-settlement/dto/full-final-settlement-report.dto';
import { FullFinalSettlementResponseDTOs } from '../full-final-settlement/dto/full-final-settlement-report.responses';
import { FullFinalSettlementReportService } from '../full-final-settlement/full-final-settlement-report.service';
import { GccStatutoryReportType as G } from '../gcc-statutory/dto/gcc-statutory-report.dto';
import { GccStatutoryResponseDTOs } from '../gcc-statutory/dto/gcc-statutory-report.responses';
import { GccStatutoryReportService } from '../gcc-statutory/gcc-statutory-report.service';
import { LoanReportType as T } from './dto/loan-report.dto';
import { LoanResponseDTOs } from './dto/loan-report.responses';
import { LoanReportService } from './loan-report.service';

vi.mock('../../database/entity-mapping', () => ({ allEntities: [], entityMapping: {} }));

const COMPANY = '22222222-2222-4222-8222-222222222222';
const OWNER = { company_id: COMPANY, user_id: '11111111-1111-4111-8111-111111111111' };
const TARUN = 'aaaaaaaa-1111-4111-8111-111111111111';
const PAY_GROUP = '33333333-3333-4333-8333-333333333333';
const RANGE = { date_preset: 'CUSTOM', from_date: '2026-11-01', to_date: '2026-11-30' };
const user = (user_id: string, first: string) => ({
  user_id,
  company_id: COMPANY,
  emp_id: first.slice(0, 3),
  email: `${first.toLowerCase()}@example.com`,
  isActive: true,
  active_status: 'ACTIVE',
  user_info: { first_name: first, last_name: 'Test' },
});
const keys = (columns: { key: string }[]) => columns.map((c) => c.key);

describe('GCC statutory, loan and full and final settlement reports', () => {
  const gcc = new GccStatutoryReportService({} as never);
  const loans = new LoanReportService({} as never);
  const fnf = new FullFinalSettlementReportService({} as never);
  beforeAll(() => Logger.overrideLogger(false));

  it('lists Keka’s reports with Swagger rows matching the columns', () => {
    const page = { page: 1, limit: 50, skip: 0 } as never;
    expect(gcc.catalog(page).total).toBe(2);
    expect(loans.catalog(page).total).toBe(4);
    expect(fnf.catalog(page).total).toBe(1);
    expect(Object.keys(GccStatutoryResponseDTOs)).toHaveLength(2);
    expect(Object.keys(LoanResponseDTOs)).toHaveLength(4);
    expect(Object.keys(FullFinalSettlementResponseDTOs)).toHaveLength(1);
    expect(gcc.reports().every((r) => r.schedulable === false)).toBe(true);
    expect(loans.reports().every((r) => r.schedulable !== false)).toBe(true);
  });

  it('serves Keka’s column lists, with Outstanding Loan’s Category off by default', () => {
    expect(keys(gcc.columns(G.DEWS_CONTRIBUTION)).slice(0, 4)).toEqual([
      'employer_id',
      'member_type',
      'contribution_due_date',
      'title',
    ]);
    expect(keys(gcc.columns(G.MONTHLY_CONTRIBUTION))).toEqual(
      expect.arrayContaining(['insurance_number', 'employee_share', 'employer_share']),
    );
    expect(keys(loans.columns(T.MONTHLY_EMI))).toEqual(
      expect.arrayContaining(['emi_principle_amount', 'emi_interest_amount', 'total_emi_amount']),
    );
    const outstanding = loans.columns(T.OUTSTANDING);
    expect(outstanding.find((c) => c.key === 'category')).toMatchObject({ default_visible: false });
    expect(keys(fnf.columns(F.EMPLOYEE_SETTLEMENT))).toEqual(
      expect.arrayContaining([
        'exit_type',
        'last_working_day',
        'ok_to_rehire',
        'leave_encashment_days',
        'net_amount',
        'net_recovery',
        'settlement_status',
      ]),
    );
  });

  it('asks for Keka’s required filters', async () => {
    await expect(
      gcc.validateSelection(G.DEWS_CONTRIBUTION, { pay_group_ids: PAY_GROUP }),
    ).rejects.toThrow('Please select Year, Month and click run');
    await expect(loans.validateSelection(T.REQUESTS, {})).rejects.toThrow(
      'Please select Date Range and click run',
    );
    await expect(loans.validateSelection(T.MONTHLY_EMI, {})).rejects.toThrow(
      'Please select Pay Group, Year, Month and click run',
    );
    await expect(fnf.validateSelection(F.EMPLOYEE_SETTLEMENT, RANGE)).rejects.toThrow(
      'Please select Pay Group and click run',
    );
    expect((await loans.validateSelection(T.OUTSTANDING, {})).filters).toEqual({});
    expect(
      (
        await loans.validateSelection(T.STATUS, {
          ...RANGE,
          loan_categories: 'SALARY_ADVANCE',
        })
      ).filters,
    ).toMatchObject({ loan_categories: 'SALARY_ADVANCE' });
  });
});

describe('Loan and F&F reports on the shared views and schedules', () => {
  let db: FakeDatabase;
  let schedules: ReportScheduleService;
  let views: ReportSavedViewService;
  const loans = new LoanReportService({} as never);
  const fnf = new FullFinalSettlementReportService({} as never);
  const gcc = new GccStatutoryReportService({} as never);

  beforeAll(() => Logger.overrideLogger(false));
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-18T04:30:00Z'));
    db = fakeDatabase({ UserEntity: [user(OWNER.user_id, 'Shin'), user(TARUN, 'Tarun')] });
    views = new ReportSavedViewService(db as never);
    schedules = new ReportScheduleService(db as never, views);
  });
  afterEach(() => vi.useRealTimers());

  it('Create a Schedule lists the loan and F&F reports, not the GCC ones', async () => {
    expect(schedules.options(loans).reports).toHaveLength(4);
    expect(schedules.options(fnf).reports).toHaveLength(1);
    expect(schedules.options(gcc).reports).toHaveLength(0);
    const schedule = await schedules.create(loans, OWNER, {
      report_type: T.OUTSTANDING,
      name: 'Outstanding loans - Monthly',
      frequency: ReportScheduleFrequency.MONTHLY,
      day_of_month: 1,
      run_time: '09:00',
      time_zone: 'Asia/Kolkata',
      recipient_user_ids: [TARUN],
      email_subject: 'Outstanding loans',
      format: 'xlsx',
      filters: { pay_group_ids: PAY_GROUP },
    } as never);
    expect(schedule).toMatchObject({ report_type: T.OUTSTANDING, format: 'xlsx' });
  });

  it('saves a view, renames it and sets it as default', async () => {
    const view = await views.create(fnf, OWNER, {
      report_type: F.EMPLOYEE_SETTLEMENT,
      name: 'November exits',
      filters: { pay_group_ids: PAY_GROUP, ...RANGE },
      columns: ['employee_number', 'last_working_day', 'net_amount'],
    });
    expect(
      await views.update(fnf, OWNER, view.report_saved_view_id, {
        name: 'Nov F&F',
        is_default: true,
      }),
    ).toMatchObject({ name: 'Nov F&F', is_default: true });
  });
});
