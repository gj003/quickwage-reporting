import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { Logger, NotImplementedException } from '@nestjs/common';
import { ReportScheduleFrequency } from '../platform/dto/report-schedule.dto';
import { fakeDatabase, type FakeDatabase } from '../platform/fake-database.testspec';
import { ReportSavedViewService } from '../platform/report-saved-view.service';
import { ReportScheduleService } from '../platform/report-schedule.service';
import { PayrollReportType, type PayrollReportRequestDTO } from './dto/payroll-report.dto';
import { PayrollReportService } from './payroll-report.service';

vi.mock('../../database/entity-mapping', () => ({ allEntities: [], entityMapping: {} }));

const COMPANY = '22222222-2222-4222-8222-222222222222';
const OWNER = { company_id: COMPANY, user_id: '11111111-1111-4111-8111-111111111111' };
const TARUN = 'aaaaaaaa-1111-4111-8111-111111111111';
const PAY_GROUP = '33333333-3333-4333-8333-333333333333';
const REVISION_FILTERS = { pay_group_ids: PAY_GROUP, date_preset: 'LAST_30_DAYS' };

const user = (user_id: string, first: string) => ({
  user_id,
  company_id: COMPANY,
  emp_id: first.slice(0, 3),
  email: `${first.toLowerCase()}@example.com`,
  isActive: true,
  active_status: 'ACTIVE',
  user_info: { first_name: first, last_name: 'Test' },
});

/** Answers the service's SQL by its shape; records every call. */
function fakeDataSource(rows: Record<string, unknown>[] = []) {
  const calls: { sql: string; params: unknown[] }[] = [];
  const query = vi.fn((sql: string, params: unknown[]) => {
    calls.push({ sql, params });
    if (sql.includes('FROM payroll_salary_component c\nLEFT JOIN'))
      return Promise.resolve([
        {
          component_code: 'BASIC',
          component_name: 'Basic',
          component_category: 'EARNING',
          component_type: 'FIXED',
          outside: false,
        },
        {
          component_code: 'PF_EE',
          component_name: 'PF Employee',
          component_category: 'DEDUCTION',
          component_type: 'CONTRIBUTION',
          outside: false,
        },
      ]);
    if (sql.includes('SELECT DISTINCT TRIM(b.bonus_type)'))
      return Promise.resolve([{ bonus_type: 'Performance Bonus' }]);
    if (sql.includes('FROM payroll_pay_group_component pgc\nJOIN')) return Promise.resolve([]);
    if (sql.includes("'payGroups' AS kind"))
      return Promise.resolve([
        {
          kind: 'payGroups',
          id: PAY_GROUP,
          label: 'Reports Group',
          country: 'IN',
          currency: 'INR',
          currency_name: 'India Rupee',
        },
        {
          kind: 'departments',
          id: '5',
          label: 'HR',
          country: null,
          currency: null,
          currency_name: null,
        },
      ]);
    if (sql.includes('FROM employee_perk\nWHERE')) return Promise.resolve([{ day: '2027-05-01' }]);
    if (sql.includes('COUNT(*)')) return Promise.resolve([{ total: rows.length }]);
    return Promise.resolve(rows);
  });
  return { query, calls };
}

const runDto = (extra: Partial<PayrollReportRequestDTO> = {}) =>
  ({ page: 1, limit: 25, ...extra }) as PayrollReportRequestDTO;

describe('PayrollReportService', () => {
  beforeAll(() => Logger.overrideLogger(false));

  it('lists all 15 Keka payroll reports; the 4 without HRMS data are flagged unavailable', () => {
    const service = new PayrollReportService({} as never);
    const catalog = service.catalog({ page: 1, limit: 50, skip: 0 } as never);
    expect(catalog.total).toBe(15);
    expect(catalog.list.filter((r) => !r.available).map((r) => r.title)).toEqual([
      'Air Ticket Booking History',
      'Air Ticket Request Report',
      'Bonus Revision Report',
      'Leave Advance Liability Report',
    ]);
    expect(
      catalog.list.find((r) => r.type === PayrollReportType.SALARY_REVISION_REPORT),
    ).toMatchObject({
      required_filters: ['pay_group_ids', 'date_range'],
      formats: ['xlsx'],
      schedulable: true,
    });
    expect(service.catalog({ page: 1, limit: 10, skip: 0, search: 'bonus' } as never).total).toBe(
      4,
    );
    // Only the runnable reports reach views, downloads and schedules.
    expect(service.reports()).toHaveLength(11);
    expect(() => service.assertAvailable(PayrollReportType.AIR_TICKET_REQUEST_REPORT)).toThrow(
      NotImplementedException,
    );
    expect(() => service.columns(PayrollReportType.BONUS_REVISION_REPORT)).toThrow(
      'Unknown payroll report',
    );
  });

  it('columns: standard ones, plus the company components and bonus types for its users', async () => {
    const service = new PayrollReportService(fakeDataSource() as never);
    expect(service.columns(PayrollReportType.CURRENT_CTC).map((c) => c.key)).not.toContain(
      'comp_basic',
    );
    const columns = await service.companyColumns(PayrollReportType.CURRENT_CTC, OWNER);
    expect(columns.map((c) => c.key)).toEqual(
      expect.arrayContaining(['bonus_performance_bonus', 'comp_basic', 'comp_pf_ee']),
    );
    expect(columns.find((c) => c.key === 'comp_basic')).toEqual({
      key: 'comp_basic',
      label: 'Basic',
      kind: 'money',
      default_visible: true,
    });
    const structure = await service.companyColumns(
      PayrollReportType.CURRENT_SALARY_STRUCTURE,
      OWNER,
    );
    expect(structure.find((c) => c.key === 'frequency')?.default_visible).toBe(false);
  });

  it('filter options: pay groups with country/currency, financial years, org dimensions', async () => {
    const service = new PayrollReportService(fakeDataSource() as never);
    const options = await service.filterOptions(COMPANY);
    expect(options.countries).toEqual([{ id: 'IN', label: 'India' }]);
    expect(options.currencies).toEqual([{ id: 'INR', label: 'India Rupee' }]);
    expect(options.payGroups).toEqual([
      { id: PAY_GROUP, label: 'Reports Group', country: 'IN', currency: 'INR' },
    ]);
    expect(options.departments).toEqual([{ id: '5', label: 'HR' }]);
    expect(options.financialYears.map((y) => y.label)).toContain('APR 2027 - MAR 2028');
    expect(options.remunerationTypes.map((r) => r.label)).toEqual([
      'Annual',
      'Monthly',
      'Daily',
      'Hourly',
      'Piece/Units',
    ]);
  });

  it('runs a page scoped to the token company, with chosen columns', async () => {
    const data = fakeDataSource([
      {
        employee_number: '87881',
        employee_name: 'Kishore Kumar',
        employee_user_id: 'u-1',
        total_ctc: '100',
        __breakup: { items: [{ componentName: 'Basic', monthlyAmount: 5 }] },
      },
    ]);
    const service = new PayrollReportService(data as never);
    const page = await service.run(
      PayrollReportType.CURRENT_CTC,
      COMPANY,
      runDto({ columns: 'employee_name,comp_basic,total_ctc', limit: 9999 }),
    );
    expect(page).toEqual({
      list: [
        { employee_name: 'Kishore Kumar', employee_user_id: 'u-1', comp_basic: 60, total_ctc: 100 },
      ],
      total: 1,
      page: 1,
      limit: 500,
      pages: 1,
    });
    const reportCall = data.calls.find((call) => call.sql.includes('WITH e AS'))!;
    expect(reportCall.params[0]).toBe(COMPANY);
    await expect(
      service.run(PayrollReportType.SALARY_REVISION_REPORT, COMPANY, runDto()),
    ).rejects.toThrow('Please select Pay Group, Date Range and click run to view the report.');
  });

  it('export request: validates format and filters now, keeps the company columns', async () => {
    const service = new PayrollReportService(fakeDataSource() as never);
    await expect(
      service.exportRequest(PayrollReportType.CURRENT_CTC, OWNER, 'pdf', {}),
    ).rejects.toThrow('Current CTC can be downloaded as: xlsx.');
    await expect(
      service.exportRequest(PayrollReportType.CURRENT_CTC, OWNER, 'xlsx', { nope: 1 }),
    ).rejects.toThrow();
    const request = await service.exportRequest(
      PayrollReportType.CURRENT_CTC,
      OWNER,
      'xlsx',
      { currency: 'INR' },
      ['employee_number', 'comp_basic'],
    );
    expect(request).toMatchObject({
      module: 'PAYROLL',
      report_title: 'Current CTC',
      filename_base: 'current-ctc',
      columns: ['employee_number', 'comp_basic'],
      filters: { currency: 'INR' },
    });
  });
});

describe('payroll reports on the shared views and schedules', () => {
  let db: FakeDatabase;
  let schedules: ReportScheduleService;
  let views: ReportSavedViewService;
  const payroll = new PayrollReportService({} as never);
  const scheduleDto = (overrides: Record<string, unknown> = {}) =>
    ({
      report_type: PayrollReportType.SALARY_REVISION_REPORT,
      name: 'Salary Revision Report - Daily',
      frequency: ReportScheduleFrequency.DAILY,
      run_time: '09:00',
      time_zone: 'Asia/Kolkata',
      recipient_user_ids: [TARUN],
      email_subject: 'Salary revisions',
      filters: REVISION_FILTERS,
      ...overrides,
    }) as never;

  beforeAll(() => Logger.overrideLogger(false));
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-18T04:30:00Z')); // Fri 18 Dec 10:00 IST
    db = fakeDatabase({ UserEntity: [user(OWNER.user_id, 'Shin'), user(TARUN, 'Tarun')] });
    views = new ReportSavedViewService(db as never);
    schedules = new ReportScheduleService(db as never, views);
  });
  afterEach(() => vi.useRealTimers());

  it('Create a Schedule lists the schedulable payroll reports with their options', () => {
    const options = schedules.options(payroll);
    expect(options.reports.map((r) => r.title)).toEqual([
      'Bonus Status Report',
      'Current CTC',
      'Current Regular Salary',
      'Current Salary Structure',
      'Current Salary Structure with Bonus',
      'Financial Information',
      'Perks Information',
      'Salary Revision Report',
    ]);
    expect(options.frequencies.map((f) => f.value)).toEqual(['DAILY', 'WEEKLY', 'MONTHLY']);
    expect(options.formats).toEqual([{ value: 'xlsx', label: 'Excel (XLSX)' }]);
    expect(options.time_zones.length).toBeGreaterThan(10);
  });

  it('schedules a report with a rolling date range and refuses the unschedulable ones', async () => {
    const schedule = await schedules.create(
      payroll,
      OWNER,
      scheduleDto({ columns: ['employee_number', 'revised_ctc'] }),
    );
    expect(schedule).toMatchObject({
      report_type: PayrollReportType.SALARY_REVISION_REPORT,
      filters: REVISION_FILTERS,
      columns: ['employee_number', 'revised_ctc'],
      next_run_at: new Date('2026-12-19T03:30:00Z'),
    });
    await expect(
      schedules.create(
        payroll,
        OWNER,
        scheduleDto({ report_type: PayrollReportType.EMPLOYEE_CTC_REPORT }),
      ),
    ).rejects.toThrow('cannot be scheduled');
    await expect(schedules.create(payroll, OWNER, scheduleDto({ filters: {} }))).rejects.toThrow(
      'Please select Pay Group, Date Range',
    );
    await expect(
      schedules.create(
        payroll,
        OWNER,
        scheduleDto({ report_type: PayrollReportType.AIR_TICKET_REQUEST_REPORT }),
      ),
    ).rejects.toThrow('Unknown payroll report');
  });

  it('saves the table as a view (filters, columns incl. components), renames it and sets default', async () => {
    const view = await views.create(payroll, OWNER, {
      report_type: PayrollReportType.CURRENT_CTC,
      name: 'CTC - Reports Group',
      filters: { pay_group_ids: PAY_GROUP, column_filters: { department: 'HR' } },
      columns: ['employee_number', 'employee_name', 'total_ctc', 'comp_basic'],
      show_column_filters: true,
    });
    expect(view).toMatchObject({
      name: 'CTC - Reports Group',
      columns: ['employee_number', 'employee_name', 'total_ctc', 'comp_basic'],
      filters: { pay_group_ids: PAY_GROUP, column_filters: { department: 'HR' } },
      show_column_filters: true,
      is_default: false,
    });
    const renamed = await views.update(payroll, OWNER, view.report_saved_view_id, {
      name: 'Reports Group CTC',
      is_default: true,
    });
    expect(renamed).toMatchObject({ name: 'Reports Group CTC', is_default: true });
    await expect(
      views.create(payroll, OWNER, {
        report_type: PayrollReportType.CURRENT_CTC,
        name: 'reports group ctc',
        filters: {},
      }),
    ).rejects.toThrow();
    await expect(
      views.create(payroll, OWNER, {
        report_type: PayrollReportType.CURRENT_REGULAR_SALARY,
        name: 'x',
        filters: {},
        columns: ['comp_basic'],
      }),
    ).rejects.toThrow('Unknown column(s)');
  });
});
