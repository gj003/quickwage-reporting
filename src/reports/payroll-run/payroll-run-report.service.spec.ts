import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { Logger, NotImplementedException } from '@nestjs/common';
import { ReportScheduleFrequency } from '../platform/dto/report-schedule.dto';
import { fakeDatabase, type FakeDatabase } from '../platform/fake-database.testspec';
import { ReportSavedViewService } from '../platform/report-saved-view.service';
import { ReportScheduleService } from '../platform/report-schedule.service';
import {
  PayrollMonth,
  PayrollRunReportType as T,
  type PayrollRunReportRequestDTO,
} from './dto/payroll-run-report.dto';
import { PayrollRunReportService } from './payroll-run-report.service';

vi.mock('../../database/entity-mapping', () => ({ allEntities: [], entityMapping: {} }));

const COMPANY = '22222222-2222-4222-8222-222222222222';
const OWNER = { company_id: COMPANY, user_id: '11111111-1111-4111-8111-111111111111' };
const TARUN = 'aaaaaaaa-1111-4111-8111-111111111111';
const PAY_GROUP = '33333333-3333-4333-8333-333333333333';
const APRIL = { pay_group_ids: PAY_GROUP, year: '2026', month: PayrollMonth.APR };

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
    if (sql.includes("'payGroups' AS kind"))
      return Promise.resolve([
        {
          kind: 'payGroups',
          id: PAY_GROUP,
          label: 'Reports Group',
          country: 'IN',
          currency: 'INR',
        },
        { kind: 'locations', id: '12', label: 'Delhi location', country: null, currency: null },
      ]);
    if (sql.includes('AS year, c.payroll_month AS month'))
      return Promise.resolve([
        { pay_group_id: PAY_GROUP, year: 2026, month: 4 },
        { pay_group_id: PAY_GROUP, year: 2026, month: 3 },
      ]);
    if (sql.includes('TRIM(b.bonus_type) AS bonus_type'))
      return Promise.resolve([
        { bonus_type: 'Diwali Bonus', day: '2025-10-20' },
        { bonus_type: 'diwali bonus', day: '2026-10-20' },
      ]);
    if (sql.includes('payroll_salary_component_accounting_code')) return Promise.resolve([]);
    if (sql.includes('COUNT(*)::int AS total FROM'))
      return Promise.resolve([{ total: rows.length }]);
    return Promise.resolve(rows);
  });
  return { query, calls };
}

const runDto = (extra: Partial<PayrollRunReportRequestDTO> = {}) =>
  ({ page: 1, limit: 25, ...extra }) as PayrollRunReportRequestDTO;

describe('PayrollRunReportService', () => {
  beforeAll(() => Logger.overrideLogger(false));

  it('lists the 27 Keka payroll run reports; the 3 without HRMS data are flagged unavailable', () => {
    const service = new PayrollRunReportService({} as never);
    const catalog = service.catalog({ page: 1, limit: 50, skip: 0 } as never);
    expect(catalog.total).toBe(27);
    expect(catalog.list.filter((r) => !r.available).map((r) => r.title)).toEqual([
      'Air Ticket Advance Accrual Report',
      'Gratuity Excluding LOP Report',
      'Gratuity Monthly Accrual Liability Report',
    ]);
    expect(catalog.list.find((r) => r.type === T.GRATUITY)).toMatchObject({
      required_filters: ['pay_group_ids', 'year', 'month'],
      output: 'download',
      schedulable: false,
    });
    expect(catalog.list.find((r) => r.type === T.EMPLOYEE_PAYROLL_STATUS)).toMatchObject({
      formats: ['xlsx', 'pdf'],
      filters: ['country', 'pay_group_ids', 'year', 'month', 'search', 'column_filters'],
    });
    expect(
      service.catalog({ page: 1, limit: 10, skip: 0, search: 'gratuity' } as never).total,
    ).toBe(3);
    expect(service.reports()).toHaveLength(24);
    expect(() => service.assertAvailable(T.GRATUITY_MONTHLY_ACCRUAL)).toThrow(
      NotImplementedException,
    );
    expect(() => service.columns(T.AIR_TICKET_ADVANCE_ACCRUAL)).toThrow(
      'Unknown payroll_run report',
    );
  });

  it('columns: standard ones, plus the company earning components', async () => {
    const service = new PayrollRunReportService(fakeDataSource() as never);
    const standard = service.columns(T.MONTHLY_COST).map((c) => c.key);
    expect(standard).not.toContain('comp_basic');
    expect(service.columns(T.MONTHLY_COST).find((c) => c.key === 'esi_employer')).toMatchObject({
      default_visible: false,
    });
    const company = (await service.companyColumns(T.MONTHLY_COST, OWNER)).map((c) => c.key);
    expect(company).toContain('comp_basic');
    expect(company).not.toContain('comp_pf_ee');
  });

  it('filter options: pay groups, finalized months, financial years, bonus types and cycles', async () => {
    const service = new PayrollRunReportService(fakeDataSource() as never);
    const options = await service.filterOptions(COMPANY);
    expect(options.countries).toEqual([{ id: 'IN', label: 'India' }]);
    expect(options.payrollMonths).toEqual([
      { pay_group_id: PAY_GROUP, year: '2026', month: 'APR', label: 'Apr 2026' },
      { pay_group_id: PAY_GROUP, year: '2026', month: 'MAR', label: 'Mar 2026' },
    ]);
    expect(options.financialYears).toEqual([
      { id: '2026-2027', label: 'APR 2026 - MAR 2027' },
      { id: '2025-2026', label: 'APR 2025 - MAR 2026' },
    ]);
    expect(options.bonusTypes).toEqual([{ id: 'Diwali Bonus', label: 'Diwali Bonus' }]);
    expect(options.bonusCycles.map((c) => c.id)).toEqual(['2026-2027', '2025-2026']);
    expect(options.datePresets.map((p) => p.label)).toEqual([
      'Last 7 days',
      'Last 30 days',
      'Custom Range',
    ]);
    expect(options.locations).toEqual([{ id: '12', label: 'Delhi location' }]);
  });

  it('runs a page scoped to the token company, with month headings', async () => {
    const data = fakeDataSource([
      {
        employee_number: '87881',
        employee_name: 'Kishore Kumar',
        employee_user_id: OWNER.user_id,
        __src: {
          calcs: [
            {
              gross_earnings: 1000,
              component_breakup: [
                { component_code: 'BASIC', component_name: 'Basic', prorated_amount: 1000 },
              ],
            },
          ],
        },
      },
    ]);
    const service = new PayrollRunReportService(data as never);
    const result = await service.run(
      T.PAY_REGISTER,
      COMPANY,
      runDto({ ...APRIL, columns: 'employee_name,comp_basic,gross_a' }),
    );
    expect(result).toMatchObject({
      total: 1,
      list: [
        {
          employee_name: 'Kishore Kumar',
          employee_user_id: OWNER.user_id,
          comp_basic: 1000,
          gross_a: 1000,
        },
      ],
      columns: [
        { key: 'employee_name', label: 'Employee Name' },
        { key: 'comp_basic', label: 'Basic' },
        { key: 'gross_a', label: 'Gross(A)' },
      ],
    });
    const reportCall = data.calls.find((c) => c.sql.includes('src AS ('))!;
    expect(reportCall.params[0]).toBe(COMPANY);
    await expect(service.run(T.PAY_REGISTER, COMPANY, runDto())).rejects.toThrow(
      'Please select Pay Group, Year, Month',
    );
  });

  it('export request: validates format and filters now, keeps the month headings', async () => {
    const service = new PayrollRunReportService(fakeDataSource() as never);
    await expect(service.exportRequest(T.PAY_REGISTER, OWNER, 'pdf', APRIL)).rejects.toThrow(
      'can be downloaded as: xlsx.',
    );
    await expect(service.exportRequest(T.PAY_REGISTER, OWNER, 'xlsx', {})).rejects.toThrow(
      'Please select Pay Group, Year, Month',
    );
    const request = await service.exportRequest(T.EMPLOYEE_PAYROLL_STATUS, OWNER, 'pdf', APRIL, [
      'employee_number',
      'payroll_status',
    ]);
    expect(request).toMatchObject({
      module: 'PAYROLL_RUN',
      report_title: 'Employee Payroll Status',
      filename_base: 'employee-payroll-status',
      columns: ['employee_number', 'payroll_status'],
      filters: APRIL,
    });
  });
});

describe('payroll run reports on the shared views and schedules', () => {
  let db: FakeDatabase;
  let schedules: ReportScheduleService;
  let views: ReportSavedViewService;
  const payrollRun = new PayrollRunReportService({} as never);
  const scheduleDto = (overrides: Record<string, unknown> = {}) =>
    ({
      report_type: T.PAY_REGISTER,
      name: 'Pay register - Monthly',
      frequency: ReportScheduleFrequency.DAILY,
      run_time: '09:00',
      time_zone: 'Asia/Kolkata',
      recipient_user_ids: [TARUN],
      email_subject: 'Pay register',
      filters: APRIL,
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

  it('Create a Schedule lists the schedulable payroll run reports with their options', () => {
    const options = schedules.options(payrollRun);
    expect(options.reports.map((r) => r.title)).toEqual([
      'Annual Cost Report (Including components paid outside Gross)',
      'Deductions and Contributions Reconciliation Report',
      'Earned Bonus Report',
      'Employee Component Compare',
      'Employee Monthly Reconciliation Report',
      'Employee Payroll Status',
      'Exits Payroll Status',
      'Gross Component Reconciliation Report',
      'Group Wise Actuals Summary',
      'Head Count Monthly Report',
      'Monthly Arrear Report',
      'Monthly Component Break Up (Pay Register)',
      'Monthly Cost Report (Including components paid outside Gross)',
      'Monthly One Time Deduction Report',
      'New Joinee Payroll Status',
      'One Time Payment Report',
      'Overtime Payment Report',
      'Salary Journal Voucher Report',
      'Shift Allowance Payment Report',
    ]);
    expect(options.frequencies.map((f) => f.value)).toEqual(['DAILY', 'WEEKLY', 'MONTHLY']);
  });

  it('schedules a report for a payroll month and refuses the unschedulable ones', async () => {
    const schedule = await schedules.create(
      payrollRun,
      OWNER,
      scheduleDto({ columns: ['employee_number', 'gross_a', 'comp_basic'] }),
    );
    expect(schedule).toMatchObject({
      report_type: T.PAY_REGISTER,
      filters: APRIL,
      columns: ['employee_number', 'gross_a', 'comp_basic'],
      next_run_at: new Date('2026-12-19T03:30:00Z'),
    });
    await expect(
      schedules.create(payrollRun, OWNER, scheduleDto({ report_type: T.COST_REPORT })),
    ).rejects.toThrow('cannot be scheduled');
    await expect(schedules.create(payrollRun, OWNER, scheduleDto({ filters: {} }))).rejects.toThrow(
      'Please select Pay Group, Year, Month',
    );
  });

  it('saves the table as a view, renames it and sets it as default', async () => {
    const view = await views.create(payrollRun, OWNER, {
      report_type: T.EMPLOYEE_COMPONENT_COMPARE,
      name: 'Mar vs Apr',
      filters: {
        pay_group_ids: PAY_GROUP,
        year_one: '2026',
        month_one: 'MAR',
        year_two: '2026',
        month_two: 'APR',
        column_filters: { department: 'QE' },
      },
      columns: ['employee_number', 'gross_pay_one', 'gross_pay_two', 'change'],
      show_column_filters: true,
    });
    expect(view).toMatchObject({
      name: 'Mar vs Apr',
      columns: ['employee_number', 'gross_pay_one', 'gross_pay_two', 'change'],
      show_column_filters: true,
    });
    const renamed = await views.update(payrollRun, OWNER, view.report_saved_view_id, {
      name: 'March to April',
      is_default: true,
    });
    expect(renamed).toMatchObject({ name: 'March to April', is_default: true });
    await expect(
      views.create(payrollRun, OWNER, {
        report_type: T.ARREAR,
        name: 'x',
        filters: APRIL,
        columns: ['comp_basic'],
      }),
    ).rejects.toThrow('Unknown column(s)');
  });
});
