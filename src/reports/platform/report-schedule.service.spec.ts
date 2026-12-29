import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { Logger, NotFoundException } from '@nestjs/common';
import { ExpenseReportType } from '../expense/dto/expense-report.dto';
import {
  ReportScheduleFrequency,
  ReportScheduleRunStatus,
  ReportScheduleStatus,
} from './dto/report-schedule.dto';
import { ExpenseReportService } from '../expense/expense-report.service';
import { fakeDatabase, type FakeDatabase } from './fake-database.testspec';
import { ReportGoneException } from './report-gone.exception';
import { ReportProviderRegistry } from './report-provider.registry';
import { ReportSavedViewService } from './report-saved-view.service';
import { ReportScheduleRunnerService } from './report-schedule-runner.service';
import { ReportScheduleService } from './report-schedule.service';

vi.mock('../../database/entity-mapping', () => ({ allEntities: [], entityMapping: {} }));

const COMPANY = '22222222-2222-4222-8222-222222222222';
const OTHER_COMPANY = '44444444-4444-4444-8444-444444444444';
const OWNER = { company_id: COMPANY, user_id: '11111111-1111-4111-8111-111111111111' };
const TARUN = 'aaaaaaaa-1111-4111-8111-111111111111';
const NENE = 'bbbbbbbb-1111-4111-8111-111111111111';
const OUTSIDER = 'cccccccc-1111-4111-8111-111111111111';
const EXPENSE_ROLE = {
  status: 'active',
  company_id: COMPANY,
  permissions: { EXPENSE: { VIEW_EXPENSE_DASHBOARD: true } },
};

const user = (user_id: string, company_id: string, first: string, extra = {}) => ({
  user_id,
  company_id,
  emp_id: first.slice(0, 3),
  email: `${first.toLowerCase()}@example.com`,
  isActive: true,
  active_status: 'ACTIVE',
  user_info: { first_name: first, last_name: 'Test' },
  userRoles: [{ role: EXPENSE_ROLE }],
  ...extra,
});

function seed() {
  return fakeDatabase({
    UserEntity: [
      user(OWNER.user_id, COMPANY, 'Shin'),
      user(TARUN, COMPANY, 'Tarun'),
      user(NENE, COMPANY, 'Nene'),
      user(OUTSIDER, OTHER_COMPANY, 'Outsider'),
    ],
  });
}

const createDto = (overrides: Record<string, unknown> = {}) =>
  ({
    report_type: ExpenseReportType.EXPENSE_CLAIMS,
    name: 'Expense Claim Report - Daily',
    frequency: ReportScheduleFrequency.DAILY,
    run_time: '00:00',
    time_zone: 'Asia/Kolkata',
    recipient_user_ids: [TARUN],
    email_subject: 'Email report scheduled',
    filters: { status: 'PAID' },
    ...overrides,
  }) as never;

const reports = new ExpenseReportService({} as never);

describe('ReportScheduleService', () => {
  let db: FakeDatabase;
  let service: ReportScheduleService;
  let views: ReportSavedViewService;

  beforeAll(() => Logger.overrideLogger(false));
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-16T08:45:00Z')); // 16 Dec 14:15 IST
    db = seed();
    views = new ReportSavedViewService(db as never);
    service = new ReportScheduleService(db as never, views);
  });
  afterEach(() => vi.useRealTimers());

  it('offers the reports, frequencies, times, zones, days, formats, limits and defaults', () => {
    const options = service.options(reports);
    expect(options.reports).toHaveLength(10);
    expect(options.reports.find((r) => r.report_type === 'expense-claims')).toMatchObject({
      title: 'Expense Claim Report',
      default_schedule_name: 'Expense Claim Report - Daily',
    });
    expect(options.frequencies.map((f) => f.label)).toEqual(['Daily', 'Weekly', 'Monthly']);
    expect(options.times).toHaveLength(48);
    expect(options.time_zones.some((z) => z.value === 'Asia/Kolkata')).toBe(true);
    expect(options.days_of_week[1]).toEqual({ value: 1, label: 'Monday' });
    expect(options.days_of_month).toHaveLength(31);
    expect(options.limits).toMatchObject({ email_subject_max: 50, email_note_max: 250 });
    expect(options.defaults).toMatchObject({
      frequency: 'DAILY',
      run_time: '00:00',
      time_zone: 'Asia/Kolkata',
    });
  });

  it('creates a schedule with the next trigger, summary and recipients', async () => {
    const schedule = await service.create(reports, OWNER, createDto({ cc_user_ids: [NENE] }));
    expect(schedule).toMatchObject({
      report_title: 'Expense Claim Report',
      status: ReportScheduleStatus.ACTIVE,
      next_run_at: new Date('2026-12-16T18:30:00Z'), // 17 Dec 00:00 IST
      summary: 'This report will be sent every day at 12:00 AM (Asia/Kolkata) starting December 17',
      recipients: [
        expect.objectContaining({ user_id: TARUN, name: 'Tarun Test', email: 'tarun@example.com' }),
      ],
      cc: [expect.objectContaining({ user_id: NENE })],
      format: 'xlsx',
      filters: { status: 'PAID' },
    });
    expect(db.tables.ReportScheduleEntity[0]).toMatchObject({
      company_id: COMPANY,
      created_by: OWNER.user_id,
      module: 'EXPENSE',
    });
  });

  it('validates frequency fields, recipients and report filters', async () => {
    await expect(
      service.create(reports, OWNER, createDto({ frequency: ReportScheduleFrequency.WEEKLY })),
    ).rejects.toThrow('day_of_week');
    await expect(
      service.create(reports, OWNER, createDto({ frequency: ReportScheduleFrequency.MONTHLY })),
    ).rejects.toThrow('day_of_month');
    await expect(
      service.create(reports, OWNER, createDto({ recipient_user_ids: [OUTSIDER] })),
    ).rejects.toThrow('not active employees');
    await expect(
      service.create(reports, OWNER, createDto({ filters: { currency: 'INR' } })),
    ).rejects.toMatchObject({ status: 400 });
    expect(db.tables.ReportScheduleEntity ?? []).toHaveLength(0);
  });

  it('hides and refuses reports that are not schedulable (download-only)', async () => {
    const exportOnly = Object.assign(Object.create(reports), {
      reports: () => [
        ...reports.reports(),
        { type: 'archive', title: 'Archive', description: '', schedulable: false },
      ],
    });
    expect(service.options(exportOnly).reports.map((r) => r.report_type)).not.toContain('archive');
    await expect(
      service.create(exportOnly, OWNER, createDto({ report_type: 'archive' })),
    ).rejects.toThrow('cannot be scheduled');
  });

  it('copies filters and columns from a saved view of the same report', async () => {
    const view = await views.create(reports, OWNER, {
      report_type: ExpenseReportType.EXPENSE_CLAIMS,
      name: 'Paid',
      filters: { status: 'PAID,APPROVED' },
      columns: ['claim_number', 'total_amount'],
    } as never);
    const schedule = await service.create(
      reports,
      OWNER,
      createDto({ filters: undefined, report_saved_view_id: view.report_saved_view_id }),
    );
    expect(schedule).toMatchObject({
      filters: { status: 'PAID,APPROVED' },
      columns: ['claim_number', 'total_amount'],
      report_saved_view_id: view.report_saved_view_id,
    });
    await expect(
      service.create(
        reports,
        OWNER,
        createDto({
          report_type: ExpenseReportType.ADVANCE_REQUESTS,
          filters: undefined,
          report_saved_view_id: view.report_saved_view_id,
        }),
      ),
    ).rejects.toThrow('different report');
  });

  it('edits timing (recomputing the next trigger), pauses and resumes', async () => {
    const { report_schedule_id: id } = await service.create(reports, OWNER, createDto());
    const weekly = await service.update(reports, OWNER, id, {
      frequency: ReportScheduleFrequency.WEEKLY,
      day_of_week: 1,
      run_time: '09:30',
    });
    expect(weekly).toMatchObject({
      frequency: 'WEEKLY',
      day_of_week: 1,
      next_run_at: new Date('2026-12-21T04:00:00Z'),
    });
    const paused = await service.update(reports, OWNER, id, {
      status: ReportScheduleStatus.PAUSED,
    });
    expect(paused).toMatchObject({ next_run_at: null, summary: 'This schedule is paused.' });
    const resumed = await service.update(reports, OWNER, id, {
      status: ReportScheduleStatus.ACTIVE,
    });
    expect(resumed.next_run_at).toEqual(new Date('2026-12-21T04:00:00Z'));
    expect(db.tables.ReportScheduleEntity[0].updated_by).toBe(OWNER.user_id);
  });

  it('scopes list, logs and delete to the creator in their company', async () => {
    const mine = await service.create(reports, OWNER, createDto());
    await service.create(
      reports,
      OWNER,
      createDto({
        name: 'Advance weekly',
        report_type: ExpenseReportType.ADVANCE_REQUESTS,
        filters: {},
        frequency: ReportScheduleFrequency.WEEKLY,
        day_of_week: 2,
      }),
    );
    const someoneElse = { company_id: COMPANY, user_id: TARUN };

    const page = await service.list(reports, OWNER, {
      search: 'daily',
      page: 1,
      limit: 10,
    } as never);
    expect(page.list.map((s) => s.name)).toEqual(['Expense Claim Report - Daily']);
    expect(
      (await service.list(reports, OWNER, { frequency: 'WEEKLY', page: 1, limit: 10 } as never))
        .total,
    ).toBe(1);
    expect((await service.list(reports, someoneElse, { page: 1, limit: 10 } as never)).total).toBe(
      0,
    );
    await expect(service.get(reports, someoneElse, mine.report_schedule_id)).rejects.toMatchObject({
      status: 404,
    });

    const logs = await service.logs(reports, OWNER, mine.report_schedule_id, {
      page: 1,
      limit: 10,
    } as never);
    expect(logs).toMatchObject({
      next_trigger_at: new Date('2026-12-16T18:30:00Z'),
      created_by: 'Shin Test',
      last_modified_by: 'Shin Test',
      list: [],
      total: 0,
    });

    await expect(
      service.remove(reports, someoneElse, mine.report_schedule_id),
    ).rejects.toMatchObject({
      status: 404,
    });
    await service.remove(reports, OWNER, mine.report_schedule_id);
    expect(db.tables.ReportScheduleEntity[0].deleted_at).toBeInstanceOf(Date);
  });
});

describe('ReportScheduleRunnerService.execute', () => {
  let db: FakeDatabase;
  let mail: { sendMail: ReturnType<typeof vi.fn> };
  let exportsService: { buildFile: ReturnType<typeof vi.fn> };
  let service: ReportScheduleService;
  let runner: ReportScheduleRunnerService;

  beforeAll(() => Logger.overrideLogger(false));
  beforeEach(() => {
    db = seed();
    service = new ReportScheduleService(db as never, new ReportSavedViewService(db as never));
    mail = { sendMail: vi.fn().mockResolvedValue({ messageId: 'm-1' }) };
    exportsService = {
      buildFile: vi.fn().mockResolvedValue({
        buffer: Buffer.from('PK'),
        row_count: 4,
        file_name: 'expense-claims-2026-12-17.xlsx',
        mime_type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      }),
    };
    const registry = new ReportProviderRegistry();
    registry.register(reports);
    runner = new ReportScheduleRunnerService(
      db as never,
      registry,
      exportsService as never,
      service,
      mail as never,
    );
  });

  async function scheduleAndRun(overrides: Record<string, unknown> = {}) {
    const dto = await service.create(
      reports,
      OWNER,
      createDto({ cc_user_ids: [NENE], email_note: 'FYI', ...overrides }),
    );
    const schedule = db.tables.ReportScheduleEntity.find(
      (s) => s.report_schedule_id === dto.report_schedule_id,
    )!;
    const run = await db.create('ReportScheduleRunEntity', {
      company_id: COMPANY,
      report_schedule_id: schedule.report_schedule_id,
      status: ReportScheduleRunStatus.RUNNING,
      scheduled_for: schedule.next_run_at,
    });
    await runner.execute({ ...schedule } as never, run as never);
    return db.tables.ReportScheduleRunEntity.find(
      (r) => r.report_schedule_run_id === run.report_schedule_run_id,
    )!;
  }

  it('emails the report file to recipients and CC and records the run', async () => {
    const exportRequest = vi.spyOn(reports, 'exportRequest');
    const run = await scheduleAndRun();
    // Reports mask ID numbers in files that go out by email.
    expect(exportRequest.mock.calls[0][1]).toMatchObject({ is_emailed: true });
    exportRequest.mockRestore();
    expect(mail.sendMail).toHaveBeenCalledWith(
      expect.objectContaining({
        to: ['tarun@example.com'],
        cc: ['nene@example.com'],
        subject: 'Email report scheduled',
        attachments: [expect.objectContaining({ filename: 'expense-claims-2026-12-17.xlsx' })],
      }),
    );
    expect(mail.sendMail.mock.calls[0][0].text).toMatch(
      /^FYI\n\nAttached is the Expense Claim Report \(4 records\)/,
    );
    expect(run).toMatchObject({
      status: 'SENT',
      row_count: 4,
      recipient_count: 2,
      error_message: null,
    });
    expect(db.tables.ReportScheduleEntity[0].last_run_status).toBe('SENT');
  });

  it('does not send when the owner lost the permission or left', async () => {
    db.tables.UserEntity[0].userRoles = [];
    const run = await scheduleAndRun();
    expect(mail.sendMail).not.toHaveBeenCalled();
    expect(run).toMatchObject({
      status: 'FAILED',
      error_message: expect.stringContaining('no longer has access'),
    });
  });

  it('skips when no recipient is still active', async () => {
    const dto = await service.create(reports, OWNER, createDto());
    db.tables.UserEntity.find((u) => u.user_id === TARUN)!.isActive = false;
    const schedule = db.tables.ReportScheduleEntity.find(
      (s) => s.report_schedule_id === dto.report_schedule_id,
    )!;
    const run = await db.create('ReportScheduleRunEntity', {
      company_id: COMPANY,
      report_schedule_id: schedule.report_schedule_id,
      status: 'RUNNING',
      scheduled_for: schedule.next_run_at,
    });
    await runner.execute(schedule as never, run as never);
    expect(mail.sendMail).not.toHaveBeenCalled();
    expect(db.tables.ReportScheduleRunEntity[0]).toMatchObject({ status: 'SKIPPED' });
  });

  it('pauses the schedule when the owner can no longer open the report', async () => {
    const gone = vi
      .spyOn(reports, 'exportRequest')
      .mockRejectedValueOnce(new ReportGoneException('Custom report not found.'));
    const run = await scheduleAndRun();
    gone.mockRestore();
    expect(mail.sendMail).not.toHaveBeenCalled();
    expect(run).toMatchObject({
      status: 'FAILED',
      error_message: expect.stringContaining('was paused'),
    });
    expect(db.tables.ReportScheduleEntity[0]).toMatchObject({
      status: 'PAUSED',
      last_run_status: 'FAILED',
    });
  });

  it('keeps the schedule running when something else was not found', async () => {
    const missing = vi
      .spyOn(reports, 'exportRequest')
      .mockRejectedValueOnce(new NotFoundException('Pay component not found.'));
    const run = await scheduleAndRun();
    missing.mockRestore();
    expect(run).toMatchObject({
      status: 'FAILED',
      error_message: 'The report could not be generated or emailed.',
    });
    expect(db.tables.ReportScheduleEntity[0]).toMatchObject({ status: 'ACTIVE' });
  });

  it('records a generic failure when mail delivery fails', async () => {
    mail.sendMail.mockRejectedValue(new Error('SES throttled for tarun@example.com'));
    const run = await scheduleAndRun();
    expect(run).toMatchObject({
      status: 'FAILED',
      error_message: 'The report could not be generated or emailed.',
    });
    expect(db.tables.ReportScheduleEntity[0].status).toBe('ACTIVE');
  });
});
