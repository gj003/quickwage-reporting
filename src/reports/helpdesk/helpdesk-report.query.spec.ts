import { describe, expect, it, vi } from 'vitest';
import { ArgumentMetadata, ValidationPipe } from '@nestjs/common';
import { GUARDS_METADATA } from '@nestjs/common/constants';
import { REQUIRED_PERMISSIONS_KEY } from '../../auth/auth.decorators';
import { JwtAuthGuard } from '../../auth/jwt-auth.guard';
import { PermissionGuard } from '../../auth/permission.guard';
import { MODULE_NAME, RolePermissionType } from '../../common/enum';
import {
  HelpdeskDatePreset,
  HelpdeskReportRequestDTO,
  HelpdeskReportType,
} from './dto/helpdesk-report.dto';
import {
  HELPDESK_REPORT_DEFINITIONS,
  getHelpdeskReportDefinition,
} from './helpdesk-report.definitions';
import {
  buildHelpdeskReportQuery,
  displayDate,
  formatDuration,
  parseHelpdeskReportFilters,
  presetRange,
  resolveColumnKeys,
  shiftDate,
  toFileRow,
  toJsonRow,
  todayIn,
} from './helpdesk-report.query';
import { HelpdeskReportService } from './helpdesk-report.service';
import { HelpdeskReportsController } from './helpdesk-reports.controller';
import { HelpdeskReportPlatformController } from './helpdesk-reports.module';

vi.mock('../../database/entity-mapping', () => ({ allEntities: [], entityMapping: {} }));

const COMPANY = '22222222-2222-4222-8222-222222222222';
const def = getHelpdeskReportDefinition;
const parse = (type: HelpdeskReportType, dto: object, today = '2026-12-17') =>
  parseHelpdeskReportFilters(def(type), dto as never, today);

describe('helpdesk report formatting', () => {
  it.each([
    [null, '-'],
    [0, '0 minutes'],
    [1, '1 minute'],
    [4.4, '4 minutes'],
    [60, '1 hour'],
    [157, '2 hours 37 minutes'],
    [480, '8 hours'],
    [2880, '2 days'],
    [1500, '1 day 1 hour'],
  ])('formatDuration(%s) = %s', (minutes, text) => {
    expect(formatDuration(minutes)).toBe(text);
  });

  it('formats dates as Keka does', () => {
    expect(displayDate('2026-12-17')).toBe('17 Dec 2026');
    expect(displayDate(null)).toBe('');
  });
});

describe('helpdesk date ranges', () => {
  it('shifts calendar dates, clamping to month end', () => {
    expect(shiftDate('2026-03-31', { months: -1 })).toBe('2026-02-28');
    expect(shiftDate('2026-01-01', { days: -1 })).toBe('2025-12-31');
    expect(shiftDate('2028-02-29', { years: -2 })).toBe('2026-02-28');
  });

  it.each([
    [HelpdeskDatePreset.LAST_7_DAYS, '2026-12-11'],
    [HelpdeskDatePreset.LAST_14_DAYS, '2026-12-04'],
    [HelpdeskDatePreset.LAST_30_DAYS, '2026-11-18'],
    [HelpdeskDatePreset.LAST_3_MONTHS, '2026-09-18'],
    [HelpdeskDatePreset.LAST_6_MONTHS, '2026-06-18'],
    [HelpdeskDatePreset.LAST_1_YEAR, '2025-12-18'],
  ])('%s ends today and starts on %s', (preset, from) => {
    expect(presetRange(preset, '2026-12-17')).toEqual({ from_date: from, to_date: '2026-12-17' });
  });

  it('takes today in the report time zone', () => {
    const lateUtc = new Date('2026-12-17T20:00:00Z');
    expect(todayIn('Asia/Kolkata', lateUtc)).toBe('2026-12-18');
    expect(todayIn('UTC', lateUtc)).toBe('2026-12-17');
  });
});

describe('parseHelpdeskReportFilters', () => {
  it('resolves presets at run time and rejects a preset with custom dates', () => {
    expect(parse(HelpdeskReportType.ALL_TICKETS, { date_preset: 'LAST_7_DAYS' })).toMatchObject({
      from_date: '2026-12-11',
      to_date: '2026-12-17',
    });
    expect(
      parse(HelpdeskReportType.ALL_TICKETS, {
        date_preset: 'CUSTOM',
        from_date: '2026-12-01',
        to_date: '2026-12-05',
      }),
    ).toMatchObject({ from_date: '2026-12-01', to_date: '2026-12-05' });
    expect(() =>
      parse(HelpdeskReportType.ALL_TICKETS, { date_preset: 'LAST_7_DAYS', to_date: '2026-12-05' }),
    ).toThrow(/either date_preset/);
  });

  it("rejects filters the report doesn't have", () => {
    expect(() =>
      parse(HelpdeskReportType.TICKET_AGGREGATES_BY_CATEGORY, { status: 'OPEN' }),
    ).toThrow(/does not support filter\(s\): status/);
    expect(() => parse(HelpdeskReportType.ALL_TICKETS, { closing_reason_ids: COMPANY })).toThrow(
      /closing_reason_ids/,
    );
    expect(() =>
      parse(HelpdeskReportType.ARCHIVED_TICKETS, { date_preset: 'LAST_7_DAYS' }),
    ).toThrow(/date_preset/);
  });

  it('archived tickets only accept dates at least two years ago', () => {
    expect(() => parse(HelpdeskReportType.ARCHIVED_TICKETS, { to_date: '2025-01-01' })).toThrow(
      /on or before 2024-12-17/,
    );
    expect(
      parse(HelpdeskReportType.ARCHIVED_TICKETS, {
        from_date: '2020-01-01',
        to_date: '2024-12-17',
      }),
    ).toMatchObject({ to_date: '2024-12-17' });
  });
});

describe('buildHelpdeskReportQuery', () => {
  it('binds company, time zone and every filter value', () => {
    const filters = parse(HelpdeskReportType.ALL_TICKETS, {
      date_preset: 'LAST_30_DAYS',
      status: 'OPEN,CLOSED',
      priority: 'NA',
      category_ids: 'AAAAAAAA-0000-4000-8000-000000000001',
      search: "50%_o'k",
    });
    const query = buildHelpdeskReportQuery(def(HelpdeskReportType.ALL_TICKETS), COMPANY, filters, {
      limit: 10,
      offset: 20,
    });
    expect(query.rows.params).toEqual([
      COMPANY,
      'Asia/Kolkata',
      '2026-11-18',
      '2026-12-17',
      ['OPEN', 'CLOSED'],
      ['NA'],
      ['aaaaaaaa-0000-4000-8000-000000000001'],
      "%50\\%\\_o'k%",
      10,
      20,
    ]);
    expect(query.count.params).toEqual(query.rows.params.slice(0, -2));
    expect(query.rows.sql).not.toContain("o'k");
    expect(query.rows.sql).toMatch(/LIMIT \$9 OFFSET \$10$/);
    expect(query.count.sql).not.toMatch(/\$9|\$10/);
  });

  it('counts groups for summary reports and adds the archive cutoff', () => {
    const empty = parse(HelpdeskReportType.TICKET_AGGREGATES_BY_ASSIGNEE, {});
    const grouped = buildHelpdeskReportQuery(
      def(HelpdeskReportType.TICKET_AGGREGATES_BY_ASSIGNEE),
      COMPANY,
      empty,
    );
    expect(grouped.count.sql).toContain('grouped_rows');
    expect(grouped.rows.sql).toContain('GROUP BY tk.assignee_key');

    const archived = buildHelpdeskReportQuery(
      def(HelpdeskReportType.ARCHIVED_TICKETS),
      COMPANY,
      parse(HelpdeskReportType.ARCHIVED_TICKETS, {}),
    );
    expect(archived.rows.params).toEqual([COMPANY, 'Asia/Kolkata', 2]);
    expect(archived.rows.sql).toContain("INTERVAL '1 year'");
  });
});

describe('helpdesk row shaping and columns', () => {
  const allTickets = def(HelpdeskReportType.ALL_TICKETS);
  const raw = {
    ticket_number: 'HD000001',
    ticket_raised_by: 'Shin Chan',
    ticket_raised_by_job_title: 'Engineer',
    raised_on: '2026-12-17',
    priority: 'NA',
    ticket_status: 'ON_HOLD',
    on_hold_for: 180,
    assigned_to: null,
  };

  it('keeps the job title with the raiser and labels files', () => {
    expect(toJsonRow(allTickets, raw, ['ticket_raised_by'])).toEqual({
      ticket_raised_by: 'Shin Chan',
      ticket_raised_by_job_title: 'Engineer',
    });
    expect(
      toFileRow(allTickets, raw, [
        'ticket_number',
        'raised_on',
        'priority',
        'ticket_status',
        'on_hold_for',
        'assigned_to',
      ]),
    ).toEqual({
      'Ticket Number': 'HD000001',
      'Raised On': '17 Dec 2026',
      Priority: 'NA',
      'Ticket Status': 'On Hold',
      'On Hold For': '3 hours',
      'Assigned To': 'Unassigned',
    });
  });

  it('lists the Keka columns and validates column choices', () => {
    const service = new HelpdeskReportService({} as never);
    expect(service.columns(HelpdeskReportType.ALL_TICKETS).map((c) => c.label)).toEqual([
      'Ticket Number',
      'Title',
      'Ticket Category',
      'Employee Number',
      'Ticket Raised By',
      'Raised On',
      'Priority',
      'Assigned To',
      'Escalation Reason',
      'Expected First Response Time',
      'Actual First Response Time',
      'Time Since Escalation (MFRT)',
      'Expected Resolution Time',
      'Actual Resolution Time',
      'Time Since Escalation (MRT)',
      'Ticket Status',
      'On Hold For',
      'On Hold Reason',
      'Last Updated',
      'Closed On',
      'Closed By',
    ]);
    expect(service.columns(HelpdeskReportType.TICKET_AGGREGATES_BY_CATEGORY)).toHaveLength(18);
    expect(service.columns(HelpdeskReportType.TICKET_AGGREGATES_BY_ASSIGNEE)[3]).toEqual({
      key: 'open_high_priority',
      label: 'Open / High Priority',
      kind: 'count',
    });
    expect(() => resolveColumnKeys(allTickets, ['ticket_raised_by_job_title'])).toThrow(
      /Unknown column/,
    );
    expect(() => service.columns('nope')).toThrow(/Unknown helpdesk report/);
  });

  it('catalogs nine reports with run, export-only and schedule flags', () => {
    const service = new HelpdeskReportService({} as never);
    const catalog = service.catalog({ page: 1, limit: 20, skip: 0 } as never);
    expect(catalog.total).toBe(9);
    expect(HELPDESK_REPORT_DEFINITIONS.size).toBe(9);
    expect(catalog.list.find((r) => r.type === HelpdeskReportType.ARCHIVED_TICKETS)).toMatchObject({
      export_only: true,
      schedulable: false,
    });
    expect(
      catalog.list.find((r) => r.type === HelpdeskReportType.MONTHLY_TRENDS_OF_TICKETS_CREATED),
    ).toMatchObject({ auto_run: true, schedulable: true, date_filter_label: null });
  });

  it('refuses to run the download-only archive', async () => {
    const service = new HelpdeskReportService({} as never);
    await expect(
      service.run(HelpdeskReportType.ARCHIVED_TICKETS, COMPANY, { page: 1, limit: 10 } as never),
    ).rejects.toThrow(/can only be downloaded/);
  });
});

describe('HelpdeskReportsController', () => {
  it.each([HelpdeskReportsController, HelpdeskReportPlatformController])(
    '%o requires a valid token and the HELPDESK VIEW_REPORTS permission',
    (target) => {
      expect(Reflect.getMetadata(GUARDS_METADATA, target)).toEqual([JwtAuthGuard, PermissionGuard]);
      expect(Reflect.getMetadata(REQUIRED_PERMISSIONS_KEY, target)).toEqual([
        { module: MODULE_NAME.HELPDESK, action: RolePermissionType.VIEW_REPORTS },
      ]);
    },
  );

  it('runs reports for the token company', async () => {
    const reports = { run: vi.fn().mockResolvedValue({ list: [] }) };
    const controller = new HelpdeskReportsController(reports as never);
    const res = { locals: {} as Record<string, unknown> };
    const dto = { page: 1, limit: 10 } as HelpdeskReportRequestDTO;
    await controller.closedTickets(dto, { user: { company_id: COMPANY } } as never, res as never);
    expect(reports.run).toHaveBeenCalledWith(HelpdeskReportType.CLOSED_TICKETS, COMPANY, dto);
    expect(res.locals.message).toBe('Record successfully found.');
  });

  it('validates run query parameters', async () => {
    const pipe = new ValidationPipe({
      transform: true,
      whitelist: true,
      forbidNonWhitelisted: true,
    });
    const meta: ArgumentMetadata = { type: 'query', metatype: HelpdeskReportRequestDTO };
    await expect(
      pipe.transform({ date_preset: 'LAST_30_DAYS', status: 'OPEN,ON_HOLD', limit: '50' }, meta),
    ).resolves.toMatchObject({ limit: 50, status: 'OPEN,ON_HOLD' });
    for (const bad of [
      { status: 'PENDING' },
      { priority: 'URGENT' },
      { date_preset: 'YESTERDAY' },
      { category_ids: 'not-a-uuid' },
      { from_date: '2026-12-10', to_date: '2026-12-01' },
      { unknown: 'x' },
    ])
      await expect(pipe.transform(bad, meta)).rejects.toMatchObject({ status: 400 });
  });
});
