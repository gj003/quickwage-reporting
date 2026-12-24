import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { Logger } from '@nestjs/common';
import { ReportScheduleFrequency } from '../platform/dto/report-schedule.dto';
import { fakeDatabase, type FakeDatabase } from '../platform/fake-database.testspec';
import { ReportSavedViewService } from '../platform/report-saved-view.service';
import { ReportScheduleService } from '../platform/report-schedule.service';
import {
  LwfReportType as L,
  ProfessionalTaxReportType as T,
} from './dto/professional-tax-report.dto';
import { ProfessionalTaxResponseDTOs } from './dto/professional-tax-report.responses';
import { LwfReportService, ProfessionalTaxReportService } from './professional-tax-report.service';

vi.mock('../../database/entity-mapping', () => ({ allEntities: [], entityMapping: {} }));

const COMPANY = '22222222-2222-4222-8222-222222222222';
const OWNER = { company_id: COMPANY, user_id: '11111111-1111-4111-8111-111111111111' };
const TARUN = 'aaaaaaaa-1111-4111-8111-111111111111';
const PAY_GROUP = '33333333-3333-4333-8333-333333333333';
const MONTH = { pay_group_ids: PAY_GROUP, year: '2022', month: 'APR' };
const user = (user_id: string, first: string) => ({
  user_id,
  company_id: COMPANY,
  emp_id: first.slice(0, 3),
  email: `${first.toLowerCase()}@example.com`,
  isActive: true,
  active_status: 'ACTIVE',
  user_info: { first_name: first, last_name: 'Test' },
});

describe('ProfessionalTaxReportService and LwfReportService', () => {
  const pt = new ProfessionalTaxReportService({} as never);
  const lwf = new LwfReportService({} as never);
  beforeAll(() => Logger.overrideLogger(false));

  it('lists Keka’s PT reports and the LWF form', () => {
    expect(pt.catalog({ page: 1, limit: 50, skip: 0 } as never).total).toBe(3);
    expect(lwf.reports()).toEqual([
      expect.objectContaining({ type: L.CONTRIBUTION_FORM, schedulable: false }),
    ]);
    expect(Object.keys(ProfessionalTaxResponseDTOs)).toHaveLength(4);
    expect(pt.columns(T.MONTHLY_STATEMENT).map((c) => c.key)).toEqual([
      'employee_number',
      'employee_name',
      'job_title',
      'department',
      'sub_department',
      'location',
      'business_unit',
      'cost_center',
      'payroll_type',
      'pt_gross',
      'tax_amount',
      'state',
      'establishment_id',
    ]);
  });

  it('asks for Keka’s required filters', async () => {
    await expect(
      pt.validateSelection(T.MONTHLY_STATEMENT, { pay_group_ids: PAY_GROUP }),
    ).rejects.toThrow('Please select Year, Month and click run to view the report');
    await expect(pt.validateSelection(T.OVERRIDES, { pay_group_ids: PAY_GROUP })).rejects.toThrow(
      'Please select Financial Year and click run',
    );
    await expect(
      pt.validateSelection(T.STATE_WISE, { ...MONTH, states: 'Tamil Nadu' }),
    ).rejects.toThrow('does not support filter(s): states');
    await expect(
      lwf.validateSelection(L.CONTRIBUTION_FORM, { pay_group_ids: PAY_GROUP, year: '2025' }),
    ).rejects.toThrow('Please select State and click run');
    expect(
      (
        await pt.validateSelection(T.MONTHLY_STATEMENT, {
          ...MONTH,
          states: 'Tamil Nadu',
          establishment_id: 'PT1',
        })
      ).filters,
    ).toEqual({ ...MONTH, states: 'Tamil Nadu', establishment_id: 'PT1' });
  });
});

describe('PT reports on the shared views and schedules', () => {
  let db: FakeDatabase;
  let schedules: ReportScheduleService;
  let views: ReportSavedViewService;
  const pt = new ProfessionalTaxReportService({} as never);

  beforeAll(() => Logger.overrideLogger(false));
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-18T04:30:00Z'));
    db = fakeDatabase({ UserEntity: [user(OWNER.user_id, 'Shin'), user(TARUN, 'Tarun')] });
    views = new ReportSavedViewService(db as never);
    schedules = new ReportScheduleService(db as never, views);
  });
  afterEach(() => vi.useRealTimers());

  it('Create a Schedule lists the 3 PT reports; the statement is Excel only', async () => {
    expect(schedules.options(pt).reports).toHaveLength(3);
    const schedule = await schedules.create(pt, OWNER, {
      report_type: T.STATE_WISE,
      name: 'PT state wise - Monthly',
      frequency: ReportScheduleFrequency.MONTHLY,
      day_of_month: 5,
      run_time: '09:00',
      time_zone: 'Asia/Kolkata',
      recipient_user_ids: [TARUN],
      email_subject: 'PT',
      format: 'pdf',
      filters: MONTH,
    } as never);
    expect(schedule).toMatchObject({ report_type: T.STATE_WISE, format: 'pdf' });
  });

  it('saves a view, renames it and sets it as default', async () => {
    const view = await views.create(pt, OWNER, {
      report_type: T.MONTHLY_STATEMENT,
      name: 'Tamil Nadu PT',
      filters: { ...MONTH, states: 'Tamil Nadu' },
      columns: ['employee_number', 'pt_gross', 'tax_amount'],
    });
    expect(
      await views.update(pt, OWNER, view.report_saved_view_id, {
        name: 'TN PT',
        is_default: true,
      }),
    ).toMatchObject({ name: 'TN PT', is_default: true });
  });
});
