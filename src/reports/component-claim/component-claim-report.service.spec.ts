import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { Logger, NotFoundException } from '@nestjs/common';
import { ReportScheduleFrequency } from '../platform/dto/report-schedule.dto';
import { fakeDatabase, type FakeDatabase } from '../platform/fake-database.testspec';
import { ReportSavedViewService } from '../platform/report-saved-view.service';
import { ReportScheduleService } from '../platform/report-schedule.service';
import { PayrollMonth } from '../payroll-run/dto/payroll-run-report.dto';
import {
  ComponentClaimReportType as T,
  type ComponentClaimReportRequestDTO,
} from './dto/component-claim-report.dto';
import { ComponentClaimReportService } from './component-claim-report.service';

vi.mock('../../database/entity-mapping', () => ({ allEntities: [], entityMapping: {} }));

const COMPANY = '22222222-2222-4222-8222-222222222222';
const OWNER = { company_id: COMPANY, user_id: '11111111-1111-4111-8111-111111111111' };
const TARUN = 'aaaaaaaa-1111-4111-8111-111111111111';
const PAY_GROUP = '33333333-3333-4333-8333-333333333333';
const CREATED = '77777777-0000-4000-8000-000000000001';
const COMPONENT_11 = '77777777-0000-4000-8000-000000000002';
const FY = { component_id: CREATED, pay_group_ids: PAY_GROUP, financial_year: '2025-2026' };
const DEC = {
  component_id: CREATED,
  pay_group_ids: PAY_GROUP,
  year: '2025',
  month: PayrollMonth.DEC,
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

const COMPONENTS = [
  { id: COMPONENT_11, code: 'COMPONENT_11', name: 'Component 11', active: true },
  { id: CREATED, code: 'CREATED_REIMBURSABLE', name: 'Created Reimbursable', active: true },
];

function fakeDataSource(rows: Record<string, unknown>[] = []) {
  const calls: { sql: string; params: unknown[] }[] = [];
  const query = vi.fn((sql: string, params: unknown[]) => {
    calls.push({ sql, params });
    if (sql.includes('allow_employee_level_override = true OR EXISTS'))
      return Promise.resolve(params[1] ? COMPONENTS.filter((c) => c.id === params[1]) : COMPONENTS);
    if (sql.includes("'payGroups' AS kind"))
      return Promise.resolve([
        { kind: 'payGroups', id: PAY_GROUP, label: 'GG suppliers', country: 'IN', currency: 'INR' },
        { kind: 'departments', id: '5', label: 'QA', country: null, currency: null },
      ]);
    if (sql.includes('AS year, c.payroll_month AS month'))
      return Promise.resolve([
        { pay_group_id: PAY_GROUP, year: 2026, month: 4 },
        { pay_group_id: PAY_GROUP, year: 2025, month: 12 },
      ]);
    if (sql.includes('COUNT(*)::int AS total FROM'))
      return Promise.resolve([{ total: rows.length }]);
    return Promise.resolve(rows);
  });
  return { query, calls };
}

const runDto = (extra: Partial<ComponentClaimReportRequestDTO> = {}) =>
  ({ page: 1, limit: 25, ...extra }) as ComponentClaimReportRequestDTO;

describe('ComponentClaimReportService', () => {
  beforeAll(() => Logger.overrideLogger(false));

  it('lists Keka’s two cards per reimbursable component, annual ones first', async () => {
    const service = new ComponentClaimReportService(fakeDataSource() as never);
    const catalog = await service.catalog(COMPANY, { page: 1, limit: 50, skip: 0 } as never);
    expect(catalog.total).toBe(4);
    expect(catalog.list.map((item) => item.title)).toEqual([
      'Annual Component 11 Claim Report',
      'Annual Created Reimbursable Claim Report',
      'Component 11',
      'Created Reimbursable',
    ]);
    expect(catalog.list[1]).toMatchObject({
      type: T.ANNUAL,
      component_id: CREATED,
      subtitle: 'Created Reimbursable Annual Statement .',
      required_filters: ['component_id', 'pay_group_ids', 'financial_year'],
      formats: ['xlsx'],
      schedulable: true,
    });
    const search = await service.catalog(COMPANY, {
      page: 1,
      limit: 50,
      skip: 0,
      search: 'annual',
    } as never);
    expect(search.total).toBe(2);
    expect(service.reports().map((r) => r.type)).toEqual([T.ANNUAL, T.MONTHLY]);
  });

  it('filter options: components, pay groups, finalized months and financial years', async () => {
    const service = new ComponentClaimReportService(fakeDataSource() as never);
    const options = await service.filterOptions(COMPANY);
    expect(options.components.map((c) => c.label)).toEqual([
      'Component 11',
      'Created Reimbursable',
    ]);
    expect(options.payGroups).toEqual([
      { id: PAY_GROUP, label: 'GG suppliers', country: 'IN', currency: 'INR' },
    ]);
    expect(options.departments).toEqual([{ id: '5', label: 'QA' }]);
    expect(options.payrollMonths.map((m) => m.label)).toEqual(['Apr 2026', 'Dec 2025']);
    expect(options.financialYears).toEqual([
      { id: '2026-2027', label: 'APR 2026 - MAR 2027', pay_group_ids: [PAY_GROUP] },
      { id: '2025-2026', label: 'APR 2025 - MAR 2026', pay_group_ids: [PAY_GROUP] },
    ]);
  });

  it('runs a page for the token company with the component’s dialog title', async () => {
    const data = fakeDataSource([
      {
        employee_number: 'A1',
        employee_name: 'A B',
        employee_user_id: 'u-1',
        total_accrued: '3000',
        paid_amount: '1000',
        remaining_balance: '2000',
      },
    ]);
    const service = new ComponentClaimReportService(data as never);
    const page = await service.run(
      T.ANNUAL,
      COMPANY,
      runDto({ ...FY, columns: 'employee_name,total_accrued,remaining_balance' }),
    );
    expect(page).toMatchObject({
      title: 'Annual Created Reimbursable Claim Report',
      component: { id: CREATED, code: 'CREATED_REIMBURSABLE', name: 'Created Reimbursable' },
      total: 1,
      list: [
        {
          employee_name: 'A B',
          employee_user_id: 'u-1',
          total_accrued: 3000,
          remaining_balance: 2000,
        },
      ],
      columns: [
        { key: 'employee_name', label: 'Employee Name' },
        { key: 'total_accrued', label: 'Total Accrued' },
        { key: 'remaining_balance', label: 'Remaining Balance' },
      ],
    });
    const report = data.calls.find((call) => call.sql.includes('FROM src'))!;
    expect(report.params[0]).toBe(COMPANY);

    await expect(
      service.run(
        T.MONTHLY,
        COMPANY,
        runDto({ ...DEC, component_id: '99999999-0000-4000-8000-000000000009' }),
      ),
    ).rejects.toThrow(NotFoundException);
    await expect(
      service.run(T.MONTHLY, COMPANY, runDto({ component_id: CREATED })),
    ).rejects.toThrow('Please select Pay Group, Year, Month');
  });

  it('export request: Excel only, titled and named for the component', async () => {
    const service = new ComponentClaimReportService(fakeDataSource() as never);
    const request = await service.exportRequest(T.MONTHLY, OWNER, 'xlsx', DEC, [
      'employee_number',
      'total_unclaimed_amount',
    ]);
    expect(request).toMatchObject({
      module: 'COMPONENT_CLAIM',
      report_type: T.MONTHLY,
      report_title: 'Created Reimbursable',
      filename_base: 'created-reimbursable',
      filters: DEC,
      columns: ['employee_number', 'total_unclaimed_amount'],
    });
    await expect(service.exportRequest(T.MONTHLY, OWNER, 'pdf', DEC)).rejects.toThrow(
      'can be downloaded as: xlsx',
    );
  });
});

describe('component claim reports on the shared views and schedules', () => {
  let db: FakeDatabase;
  let schedules: ReportScheduleService;
  let views: ReportSavedViewService;
  const claims = new ComponentClaimReportService({} as never);

  beforeAll(() => Logger.overrideLogger(false));
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-18T04:30:00Z'));
    db = fakeDatabase({ UserEntity: [user(OWNER.user_id, 'Shin'), user(TARUN, 'Tarun')] });
    views = new ReportSavedViewService(db as never);
    schedules = new ReportScheduleService(db as never, views);
  });
  afterEach(() => vi.useRealTimers());

  it('Create a Schedule lists both claim reports; a schedule keeps the component', async () => {
    const options = schedules.options(claims);
    expect(options.reports.map((r) => [r.title, r.formats])).toEqual([
      ['Annual Component Claim Report', ['xlsx']],
      ['Component Claim Report', ['xlsx']],
    ]);
    const schedule = await schedules.create(claims, OWNER, {
      report_type: T.ANNUAL,
      name: 'Created Reimbursable - Monthly',
      frequency: ReportScheduleFrequency.MONTHLY,
      day_of_month: 1,
      run_time: '09:00',
      time_zone: 'Asia/Kolkata',
      recipient_user_ids: [TARUN],
      email_subject: 'Claims',
      filters: FY,
    } as never);
    expect(schedule).toMatchObject({ report_type: T.ANNUAL, filters: FY });
    await expect(
      schedules.create(claims, OWNER, {
        report_type: T.MONTHLY,
        name: 'x',
        frequency: ReportScheduleFrequency.DAILY,
        run_time: '09:00',
        time_zone: 'Asia/Kolkata',
        recipient_user_ids: [TARUN],
        email_subject: 'x',
        filters: { pay_group_ids: PAY_GROUP },
      } as never),
    ).rejects.toThrow('Please select Component, Year, Month');
  });

  it('saves the table as a view, renames it and sets it as default', async () => {
    const view = await views.create(claims, OWNER, {
      report_type: T.MONTHLY,
      name: 'Dec claims',
      filters: { ...DEC, column_filters: { department: 'QA' } },
      columns: ['employee_number', 'pending_claim_amount_in_month'],
      show_column_filters: true,
    });
    expect(view).toMatchObject({
      name: 'Dec claims',
      filters: { ...DEC, column_filters: { department: 'QA' } },
      columns: ['employee_number', 'pending_claim_amount_in_month'],
    });
    const renamed = await views.update(claims, OWNER, view.report_saved_view_id, {
      name: 'December claims',
      is_default: true,
    });
    expect(renamed).toMatchObject({ name: 'December claims', is_default: true });
    await expect(
      views.create(claims, OWNER, {
        report_type: T.MONTHLY,
        name: 'y',
        filters: DEC,
        columns: ['pan_number'],
      }),
    ).rejects.toThrow('Unknown column(s)');
  });
});
