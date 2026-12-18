import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { Logger } from '@nestjs/common';
import { ReportScheduleFrequency } from '../platform/dto/report-schedule.dto';
import { fakeDatabase, type FakeDatabase } from '../platform/fake-database.testspec';
import { ReportSavedViewService } from '../platform/report-saved-view.service';
import { ReportScheduleService } from '../platform/report-schedule.service';
import { AssetReportType, type AssetReportRequestDTO } from './dto/asset-report.dto';
import { AssetReportService } from './asset-report.service';

vi.mock('../../database/entity-mapping', () => ({ allEntities: [], entityMapping: {} }));

const COMPANY = '22222222-2222-4222-8222-222222222222';
const OWNER = { company_id: COMPANY, user_id: '11111111-1111-4111-8111-111111111111' };
const TARUN = 'aaaaaaaa-1111-4111-8111-111111111111';
const CATEGORY = '88888888-8888-4888-8888-888888888881';
const MONITOR = '99999999-9999-4999-8999-999999999991';
const FILTERS = { category_ids: CATEGORY, type_ids: MONITOR };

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
    if (sql.includes('FROM asset_type_attributes'))
      return Promise.resolve([
        { id: 'attr-1', name: 'Screen Size', type_id: MONITOR },
        { id: 'attr-2', name: 'Panel', type_id: MONITOR },
      ]);
    if (sql.includes("'categories' AS kind"))
      return Promise.resolve([
        { kind: 'categories', id: CATEGORY, label: 'TEST - Demo Equipment', category_id: null },
        { kind: 'locations', id: '12', label: 'Bahrain', category_id: null },
        { kind: 'types', id: MONITOR, label: 'TEST - Monitor', category_id: CATEGORY },
      ]);
    if (sql.includes('COUNT(*)')) return Promise.resolve([{ total: rows.length }]);
    return Promise.resolve(rows);
  });
  return { query, calls };
}

const runDto = (extra: Partial<AssetReportRequestDTO> = {}) =>
  ({ page: 1, limit: 25, ...FILTERS, ...extra }) as AssetReportRequestDTO;

describe('AssetReportService', () => {
  beforeAll(() => Logger.overrideLogger(false));

  it('lists the three reports with required filters, formats and schedulability', () => {
    const service = new AssetReportService({} as never);
    const catalog = service.catalog({ page: 1, limit: 10, skip: 0 } as never);
    expect(
      catalog.list.map((item) => [
        item.title,
        item.required_filters,
        item.formats,
        item.schedulable,
      ]),
    ).toEqual([
      ['All Assets', ['category_ids', 'type_ids'], ['xlsx'], true],
      ['All Assets in Each Asset Type', ['category_ids', 'type_ids'], ['xlsx'], true],
      ['Recovered Assets', ['recovered_on'], ['xlsx', 'pdf'], false],
    ]);
    expect(service.columns(AssetReportType.ALL_ASSETS)).toHaveLength(19);
  });

  it('filter options: categories, types with their category and custom-field columns, locations, statuses', async () => {
    const service = new AssetReportService(fakeDataSource() as never);
    const options = await service.filterOptions(COMPANY);
    expect(options.categories).toEqual([{ id: CATEGORY, label: 'TEST - Demo Equipment' }]);
    expect(options.types).toEqual([
      {
        id: MONITOR,
        label: 'TEST - Monitor',
        category_id: CATEGORY,
        custom_fields: [
          { key: 'cf_screen_size', label: 'Screen Size' },
          { key: 'cf_panel', label: 'Panel' },
        ],
      },
    ]);
    expect(options.locations).toEqual([{ id: '12', label: 'Bahrain' }]);
    expect(options.assetStatuses.map((o) => o.label)).toEqual([
      'Available',
      'Not Available',
      'Assigned',
    ]);
    expect(options.employmentStatuses.map((o) => o.label)).toEqual(['Working', 'Relieved']);
    expect(options.warrantyExpiryPresets.map((o) => o.label)).toEqual([
      'Next 7 days',
      'Next 30 days',
      'Next 90 days',
      'Custom Range',
    ]);
  });

  it('runs a page with total and pages; By Asset Type adds the custom fields as columns', async () => {
    const data = fakeDataSource([
      { asset_id: 'TEST-MON-26-003', __custom_fields: { 'Screen Size': '27 inch' } },
    ]);
    const service = new AssetReportService(data as never);
    const page = await service.run(
      AssetReportType.ALL_ASSETS_IN_EACH_ASSET_TYPE,
      COMPANY,
      runDto(),
    );
    expect(page).toMatchObject({ total: 1, page: 1, limit: 25, pages: 1 });
    expect(page.list[0]).toMatchObject({
      asset_id: 'TEST-MON-26-003',
      cf_screen_size: '27 inch',
      cf_panel: '',
    });
    // Attributes are looked up for the selected types only.
    expect(data.calls.find((c) => c.sql.includes('asset_type_attributes'))?.params).toEqual([
      COMPANY,
      [MONITOR],
    ]);
  });

  it('does not run without the required filters', async () => {
    const service = new AssetReportService(fakeDataSource() as never);
    await expect(
      service.run(AssetReportType.ALL_ASSETS, COMPANY, {
        page: 1,
        limit: 25,
      } as AssetReportRequestDTO),
    ).rejects.toThrow('Please select Asset Category, Asset Type');
  });

  it('downloads: refuses a format the report does not offer; builds labelled rows in column order', async () => {
    const service = new AssetReportService(fakeDataSource() as never);
    await expect(
      service.exportRequest(AssetReportType.ALL_ASSETS, OWNER, 'pdf', FILTERS),
    ).rejects.toThrow('All Assets can be downloaded as: xlsx.');
    const request = await service.exportRequest(
      AssetReportType.ALL_ASSETS_IN_EACH_ASSET_TYPE,
      OWNER,
      'xlsx',
      FILTERS,
      ['asset_id', 'cf_screen_size'],
    );
    expect(request).toMatchObject({
      module: 'ASSETS',
      report_title: 'All Assets in Each Asset Type',
      filename_base: 'all-assets-in-each-asset-type',
      columns: ['asset_id', 'cf_screen_size'],
      filters: FILTERS,
    });
    await expect(
      service.exportRequest(AssetReportType.RECOVERED_ASSETS, OWNER, 'pdf', {
        recovered_preset: 'LAST_7_DAYS',
      }),
    ).resolves.toMatchObject({ format: 'pdf' });
  });
});

describe('asset reports on the shared views and schedules', () => {
  let db: FakeDatabase;
  let schedules: ReportScheduleService;
  let views: ReportSavedViewService;
  const assets = new AssetReportService({} as never);
  const scheduleDto = (overrides: Record<string, unknown> = {}) =>
    ({
      report_type: AssetReportType.ALL_ASSETS,
      name: 'All Assets - Daily',
      frequency: ReportScheduleFrequency.DAILY,
      run_time: '00:00',
      time_zone: 'Asia/Kolkata',
      recipient_user_ids: [TARUN],
      email_subject: 'Email report scheduled',
      filters: FILTERS,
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

  it('Create a Schedule offers the two inventory reports (Excel), weekdays and First…Last', () => {
    const options = schedules.options(assets);
    expect(options.reports).toEqual([
      expect.objectContaining({
        title: 'All Assets',
        default_schedule_name: 'All Assets - Daily',
        formats: ['xlsx'],
      }),
      expect.objectContaining({ title: 'All Assets in Each Asset Type', formats: ['xlsx'] }),
    ]);
    expect(options.formats).toEqual([{ value: 'xlsx', label: 'Excel (XLSX)' }]);
    expect(options.weeks_of_month.map((w) => w.label)).toEqual([
      'First',
      'Second',
      'Third',
      'Fourth',
      'Last',
    ]);
    expect(options.days_of_week.map((d) => d.label)).toContain('Monday');
    expect(options.defaults).toMatchObject({ days_of_week: [1], week_of_month: 1 });
  });

  it('schedules weekly on several days and monthly on the first Monday', async () => {
    const weekly = await schedules.create(
      assets,
      OWNER,
      scheduleDto({ frequency: ReportScheduleFrequency.WEEKLY, days_of_week: [1, 3, 5] }),
    );
    expect(weekly).toMatchObject({
      days_of_week: [1, 3, 5],
      next_run_at: new Date('2026-12-20T18:30:00Z'),
      summary: expect.stringContaining('every Monday, Wednesday and Friday'),
    });

    const monthly = await schedules.create(
      assets,
      OWNER,
      scheduleDto({ frequency: ReportScheduleFrequency.MONTHLY, week_of_month: 1, day_of_week: 1 }),
    );
    expect(monthly).toMatchObject({
      week_of_month: 1,
      day_of_week: 1,
      day_of_month: null,
      next_run_at: new Date('2027-01-03T18:30:00Z'),
      summary: expect.stringContaining('on the first Monday of every month'),
    });

    // Edit to a Custom Date: the week setting is replaced.
    const edited = await schedules.update(assets, OWNER, monthly.report_schedule_id, {
      day_of_month: 15,
    } as never);
    expect(edited).toMatchObject({ week_of_month: null, day_of_month: 15 });
  });

  it('refuses PDF, Recovered Assets, missing required filters and a week without a day', async () => {
    await expect(schedules.create(assets, OWNER, scheduleDto({ format: 'pdf' }))).rejects.toThrow(
      'All Assets can be sent as: xlsx.',
    );
    await expect(
      schedules.create(
        assets,
        OWNER,
        scheduleDto({
          report_type: AssetReportType.RECOVERED_ASSETS,
          filters: { recovered_preset: 'LAST_7_DAYS' },
        }),
      ),
    ).rejects.toThrow('cannot be scheduled');
    await expect(schedules.create(assets, OWNER, scheduleDto({ filters: {} }))).rejects.toThrow(
      'Please select Asset Category, Asset Type',
    );
    await expect(
      schedules.create(
        assets,
        OWNER,
        scheduleDto({ frequency: ReportScheduleFrequency.MONTHLY, week_of_month: 2 }),
      ),
    ).rejects.toThrow('day_of_week is required with week_of_month');
  });

  it('saves a view of the table (filters, columns, column filters) and renames it', async () => {
    const view = await views.create(assets, OWNER, {
      report_type: AssetReportType.ALL_ASSETS,
      name: 'Monitors',
      filters: { ...FILTERS, column_filters: { asset_id: '26-001' } },
      columns: ['asset_id', 'asset_name', 'asset_status'],
      show_column_filters: true,
      is_default: true,
    });
    expect(view).toMatchObject({
      name: 'Monitors',
      columns: ['asset_id', 'asset_name', 'asset_status'],
      filters: { ...FILTERS, column_filters: { asset_id: '26-001' } },
      show_column_filters: true,
      is_default: true,
    });
    const renamed = await views.update(assets, OWNER, view.report_saved_view_id, {
      name: 'Bahrain monitors',
    });
    expect(renamed.name).toBe('Bahrain monitors');
    await expect(
      views.create(assets, OWNER, {
        report_type: AssetReportType.ALL_ASSETS,
        name: 'x',
        filters: FILTERS,
        columns: ['nope'],
      }),
    ).rejects.toThrow('Unknown column(s)');
  });
});
