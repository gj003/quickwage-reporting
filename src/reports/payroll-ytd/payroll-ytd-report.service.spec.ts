import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { Logger } from '@nestjs/common';
import { ReportScheduleFrequency } from '../platform/dto/report-schedule.dto';
import { fakeDatabase, type FakeDatabase } from '../platform/fake-database.testspec';
import { ReportSavedViewService } from '../platform/report-saved-view.service';
import { ReportScheduleService } from '../platform/report-schedule.service';
import { PayrollMonth } from '../payroll-run/dto/payroll-run-report.dto';
import { runStaticColumns } from '../payroll-run/payroll-run-report.definitions';
import { PAYROLL_YTD_ROW_KEYS, PayrollYtdReportType as Y } from './dto/payroll-ytd-report.dto';
import { PAYROLL_YTD_REPORT_DEFINITIONS } from './payroll-ytd-report.definitions';
import { PayrollYtdReportService } from './payroll-ytd-report.service';

vi.mock('../../database/entity-mapping', () => ({ allEntities: [], entityMapping: {} }));

const COMPANY = '22222222-2222-4222-8222-222222222222';
const OWNER = { company_id: COMPANY, user_id: '11111111-1111-4111-8111-111111111111' };
const TARUN = 'aaaaaaaa-1111-4111-8111-111111111111';
const PAY_GROUP = '33333333-3333-4333-8333-333333333333';
const RANGE = {
  pay_group_ids: PAY_GROUP,
  from_year: '2026',
  from_month: PayrollMonth.JAN,
  to_year: '2026',
  to_month: PayrollMonth.APR,
};
const user = (user_id: string, first: string) => ({
  user_id,
  company_id: COMPANY,
  emp_id: first.slice(0, 3),
  email: `${first.toLowerCase()}@example.com`,
  isActive: true,
  active_status: 'ACTIVE',
  user_info: { first_name: first, last_name: 'Test' },
});

describe('PayrollYtdReportService', () => {
  const service = new PayrollYtdReportService({} as never);
  beforeAll(() => Logger.overrideLogger(false));
  afterEach(() => vi.useRealTimers());

  it.each([...PAYROLL_YTD_REPORT_DEFINITIONS.keys()])(
    'Swagger row keys of %s match the standard columns',
    (type) => {
      expect([...PAYROLL_YTD_ROW_KEYS[type as Y]].sort()).toEqual(
        runStaticColumns(PAYROLL_YTD_REPORT_DEFINITIONS.get(type)!)
          .map((c) => c.key)
          .sort(),
      );
    },
  );

  it('lists Keka’s five YTD reports under its own module', () => {
    expect(service.module).toBe('PAYROLL_YTD');
    const catalog = service.catalog({ page: 1, limit: 25, skip: 0 } as never);
    expect(catalog.list.map((r) => r.title)).toEqual([
      'All Employee Gross YTD Report',
      'All Employee PF YTD Report',
      'All Employee Salary YTD Report',
      'All Employee TDS YTD Report',
      'All Employees Month-on-Month YTD Report',
    ]);
    expect(catalog.list[0]).toMatchObject({
      required_filters: ['pay_group_ids', 'from_year', 'from_month', 'to_year', 'to_month'],
      formats: ['xlsx'],
      schedulable: true,
    });
    expect(catalog.list[2].filters[0]).toBe('country');
  });

  it('columns list a column per month (the current financial year as an example)', () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-18T04:30:00Z'));
    const pf = service.columns(Y.PF).map((c) => c.label);
    expect(pf.slice(12, 16)).toEqual([
      'PF Employee TOTAL',
      'PF Employer TOTAL',
      'apr 2026 PF Employee',
      'apr 2026 PF Employer',
    ]);
    expect(pf.at(-1)).toBe('mar 2027 PF Employer');
    expect(pf).toHaveLength(14 + 24);
  });

  it('validates the range and month column keys', async () => {
    await expect(
      service.validateSelection(Y.GROSS, { pay_group_ids: PAY_GROUP, from_year: '2026' }),
    ).rejects.toThrow(
      'Please select From Month, To Year, To Month and click run to view the report',
    );
    await expect(
      service.validateSelection(Y.GROSS, { ...RANGE, from_month: PayrollMonth.MAY }),
    ).rejects.toThrow('must not be before');
    await expect(service.validateSelection(Y.TDS, { ...RANGE, country: 'IN' })).rejects.toThrow(
      'does not support filter(s): country',
    );
    expect(
      (await service.validateSelection(Y.PF, RANGE, ['employee_number', 'jan_2026_pf_employee']))
        .columns,
    ).toEqual(['employee_number', 'jan_2026_pf_employee']);
    await expect(
      service.validateSelection(Y.GROSS, RANGE, ['jan_2026_pf_employee']),
    ).rejects.toThrow('Unknown column(s)');
  });
});

describe('YTD reports on the shared views and schedules', () => {
  let db: FakeDatabase;
  let schedules: ReportScheduleService;
  let views: ReportSavedViewService;
  const ytd = new PayrollYtdReportService({} as never);

  beforeAll(() => Logger.overrideLogger(false));
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-18T04:30:00Z'));
    db = fakeDatabase({ UserEntity: [user(OWNER.user_id, 'Shin'), user(TARUN, 'Tarun')] });
    views = new ReportSavedViewService(db as never);
    schedules = new ReportScheduleService(db as never, views);
  });
  afterEach(() => vi.useRealTimers());

  it('Create a Schedule lists the five YTD reports; a schedule keeps the range', async () => {
    expect(schedules.options(ytd).reports.map((r) => r.title)).toEqual([
      'All Employee Gross YTD Report',
      'All Employee PF YTD Report',
      'All Employee Salary YTD Report',
      'All Employee TDS YTD Report',
      'All Employees Month-on-Month YTD Report',
    ]);
    const schedule = await schedules.create(ytd, OWNER, {
      report_type: Y.SALARY,
      name: 'Salary YTD - Monthly',
      frequency: ReportScheduleFrequency.MONTHLY,
      day_of_month: 1,
      run_time: '09:00',
      time_zone: 'Asia/Kolkata',
      recipient_user_ids: [TARUN],
      email_subject: 'Salary YTD',
      filters: { ...RANGE, country: 'IN' },
      columns: ['employee_number', 'comp_basic', 'total_income_tax'],
    } as never);
    expect(schedule).toMatchObject({
      report_type: Y.SALARY,
      filters: { ...RANGE, country: 'IN' },
      columns: ['employee_number', 'comp_basic', 'total_income_tax'],
    });
  });

  it('saves a view with month columns, renames it and sets it as default', async () => {
    const view = await views.create(ytd, OWNER, {
      report_type: Y.GROSS,
      name: 'Q1 gross',
      filters: RANGE,
      columns: ['employee_number', 'gross_total', 'jan_2026', 'feb_2026', 'mar_2026'],
    });
    const renamed = await views.update(ytd, OWNER, view.report_saved_view_id, {
      name: 'Gross Jan to Mar',
      is_default: true,
    });
    expect(renamed).toMatchObject({
      name: 'Gross Jan to Mar',
      is_default: true,
      columns: ['employee_number', 'gross_total', 'jan_2026', 'feb_2026', 'mar_2026'],
    });
  });
});
