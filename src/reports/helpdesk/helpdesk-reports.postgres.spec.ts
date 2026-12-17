import * as fs from 'fs';
import * as path from 'path';
import ExcelJS from 'exceljs';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { DataSource } from 'typeorm';
import { applyAdditions } from '../../../scripts/apply-initial-schema.cjs';
import { DatabaseService } from '../../database/database.service';
import { ReportExportJobEntity } from '../../database/entities/report-export-job.entity';
import { ReportSavedViewEntity } from '../../database/entities/report-saved-view.entity';
import { ReportScheduleEntity } from '../../database/entities/report-schedule.entity';
import { ReportScheduleRunEntity } from '../../database/entities/report-schedule-run.entity';
import { UserEntity } from '../../database/entities/user.entity';
import { PdfService } from '../../common/pdf/pdf.service';
import { XlsxService } from '../../common/xlsx/xlsx.service';
import { ReportService } from '../report.service';
import { ReportExportFormat, ReportExportJobStatus } from '../platform/dto/report-export-job.dto';
import { ReportScheduleFrequency } from '../platform/dto/report-schedule.dto';
import { ReportExportService } from '../platform/report-export.service';
import { ReportSavedViewService } from '../platform/report-saved-view.service';
import { ReportScheduleService } from '../platform/report-schedule.service';
import { HelpdeskReportType, type HelpdeskReportRequestDTO } from './dto/helpdesk-report.dto';
import { HelpdeskReportService } from './helpdesk-report.service';

// entity-mapping require()s TS entity files, which Vitest cannot; entities are
// imported below instead.
vi.mock('../../database/entity-mapping', () => ({ allEntities: [], entityMapping: {} }));

/**
 * Runs every helpdesk report's SQL against a real PostgreSQL schema built
 * from all entities. Opt-in:
 * REPORTING_POSTGRES_TESTS=1 REPORTING_TEST_DATABASE_URL=postgres://.../<name containing "test">
 */
const COMPANY = '22222222-2222-4222-8222-222222222222';
const OTHER_COMPANY = '44444444-4444-4444-8444-444444444444';
const RAISER = '11111111-1111-4111-8111-111111111111';
const AGENT = '55555555-5555-4555-8555-555555555555';
const OTHER_EMPLOYEE = '33333333-3333-4333-8333-333333333333';
const IT = '88888888-8888-4888-8888-888888888881';
const FACILITIES = '88888888-8888-4888-8888-888888888882';
const OTHER_CATEGORY = '88888888-8888-4888-8888-888888888883';
const RESOLVED = '99999999-9999-4999-8999-999999999991';
const DUPLICATE = '99999999-9999-4999-8999-999999999992';

const page = (extra: Partial<HelpdeskReportRequestDTO> = {}) =>
  ({ page: 1, limit: 50, ...extra }) as HelpdeskReportRequestDTO;

// One fixed "now" so durations between seeded timestamps are exact.
const NOW = Date.now();
const hoursAgo = (hours: number) => new Date(NOW - hours * 3_600_000).toISOString();
const daysAgo = (days: number) => hoursAgo(days * 24);

describe.skipIf(process.env.REPORTING_POSTGRES_TESTS !== '1')(
  'helpdesk reports on PostgreSQL',
  () => {
    let setup: DataSource;
    let db: DataSource;
    let reports: HelpdeskReportService;
    let exports: ReportExportService;
    let databaseService: DatabaseService;
    const notifications = { sendPushNotification: vi.fn().mockResolvedValue({ status: 'sent' }) };
    const schema = `helpdesk_reports_test_${process.pid}`;

    const insert = async (table: string, row: Record<string, unknown>) => {
      const keys = Object.keys(row);
      await db.query(
        `INSERT INTO "${schema}"."${table}" (${keys.map((k) => `"${k}"`).join(', ')})
       VALUES (${keys.map((_, i) => `$${i + 1}`).join(', ')})`,
        Object.values(row),
      );
    };

    beforeAll(async () => {
      const url = process.env.REPORTING_TEST_DATABASE_URL;
      if (!url || !new URL(url).pathname.includes('test'))
        throw new Error('Explicit test database URL required');

      const dir = path.join(__dirname, '../../database/entities');
      const entities: unknown[] = [];
      for (const file of fs
        .readdirSync(dir)
        .filter((f) => f.endsWith('.entity.ts'))
        .sort())
        entities.push(...Object.values(await import(path.join(dir, file))));

      setup = await new DataSource({ type: 'postgres', url }).initialize();
      await setup.query(`CREATE SCHEMA "${schema}"`);
      db = await new DataSource({
        type: 'postgres',
        url,
        schema,
        entities: entities as never,
        synchronize: false,
        extra: { options: `-c search_path=${schema},public` },
      }).initialize();
      await applyAdditions(db);

      for (const id of [COMPANY, OTHER_COMPANY])
        await insert('companies', { id, company_code: `C-${id.slice(0, 4)}` });
      await insert('designations', { id: 1, name: 'IT Admin', level: 1, company_id: COMPANY });
      await insert('designations', {
        id: 2,
        name: 'Software Engineer',
        level: 2,
        company_id: COMPANY,
      });
      const people = [
        [RAISER, COMPANY, '1', 'Shin', 'Chan', 2],
        [AGENT, COMPANY, '2', 'Nene', 'Sakurada', 1],
        [OTHER_EMPLOYEE, OTHER_COMPANY, '1', 'Other', 'Tenant', null],
      ] as const;
      for (const [user_id, company_id, emp_id, first_name, last_name, designation_id] of people) {
        await insert('user', { user_id, company_id, emp_id, email: `${first_name}@test.local` });
        await insert('user_info', { user_id, first_name, last_name });
        await insert('job_details', { user_id, designation_id });
      }

      for (const [id, organization_id, code, name] of [
        [IT, COMPANY, 'HDCAT0001', 'TEST - IT Support'],
        [FACILITIES, COMPANY, 'HDCAT0002', 'TEST - Facilities'],
        [OTHER_CATEGORY, OTHER_COMPANY, 'HDCAT0003', 'Other Tenant Category'],
      ] as const)
        await insert('helpdesk_categories', {
          helpdesk_category_id: id,
          organization_id,
          category_code: code,
          name,
        });
      for (const [id, code, reason] of [
        [RESOLVED, 'HDCR1', 'Issue resolved'],
        [DUPLICATE, 'HDCR2', 'Duplicate issue'],
      ] as const)
        await insert('helpdesk_closing_reasons', {
          helpdesk_closing_reason_id: id,
          organization_id: COMPANY,
          closing_reason_code: code,
          reason,
        });

      const ticket = (row: Record<string, unknown>) =>
        insert('helpdesk_tickets', {
          organization_id: COMPANY,
          submitted_by_employee_id: RAISER,
          assigned_to_employee_id: AGENT,
          sla_status: 'on_track',
          priority: 'medium',
          ...row,
        });
      // Open, responded in 2h37m against an 8h target, resolution due in 2 days.
      await ticket({
        ticket_code: 'HD000001',
        subject: 'Laptop not booting',
        category: 'TEST - IT Support',
        helpdesk_category_id: IT,
        status: 'open',
        priority: 'high',
        created_at: hoursAgo(5),
        first_response_due_at: hoursAgo(-3),
        first_responded_at: hoursAgo(5 - 157 / 60),
        due_at: hoursAgo(5 - 48),
      });
      // On hold for 3 hours; first response missed by 1 hour.
      await ticket({
        ticket_code: 'HD000002',
        subject: 'AC not working',
        category: 'TEST - Facilities',
        helpdesk_category_id: FACILITIES,
        status: 'on_hold',
        on_hold_reason: 'Waiting for vendor',
        created_at: hoursAgo(10),
        updated_at: hoursAgo(3),
        first_response_due_at: hoursAgo(1),
      });
      // Closed 2 days ago, resolved in 4 minutes, CSAT 5.
      await ticket({
        ticket_code: 'HD000003',
        subject: 'Password reset',
        category: 'TEST - IT Support',
        helpdesk_category_id: IT,
        status: 'closed',
        priority: 'normal',
        created_at: daysAgo(2),
        first_responded_at: daysAgo(2),
        resolved_at: daysAgo(2),
        closed_at: daysAgo(2),
        resolution_minutes: 4,
        closing_reason_id: RESOLVED,
        csat_score: 5,
      });
      // Unassigned, in progress, low priority.
      await ticket({
        ticket_code: 'HD000004',
        subject: 'Desk chair broken',
        category: 'TEST - Facilities',
        helpdesk_category_id: FACILITIES,
        status: 'in_progress',
        priority: 'low',
        assigned_to_employee_id: null,
        created_at: daysAgo(20),
      });
      // Closed three years ago (archive only).
      await ticket({
        ticket_code: 'HD000005',
        subject: 'Old printer',
        category: 'TEST - IT Support',
        helpdesk_category_id: IT,
        status: 'closed',
        created_at: daysAgo(3 * 365 + 2),
        resolved_at: daysAgo(3 * 365),
        closed_at: daysAgo(3 * 365),
        resolution_minutes: 2880,
        closing_reason_id: DUPLICATE,
      });
      // Soft-deleted and other-tenant tickets never appear.
      await ticket({
        ticket_code: 'HD000006',
        subject: 'Deleted',
        status: 'open',
        category: 'X',
        created_at: hoursAgo(1),
        deleted_at: hoursAgo(1),
      });
      await ticket({
        ticket_code: 'HD999999',
        subject: 'Other tenant ticket',
        category: 'Other Tenant Category',
        helpdesk_category_id: OTHER_CATEGORY,
        organization_id: OTHER_COMPANY,
        submitted_by_employee_id: OTHER_EMPLOYEE,
        assigned_to_employee_id: OTHER_EMPLOYEE,
        status: 'open',
        created_at: hoursAgo(1),
      });

      reports = new HelpdeskReportService(db);
      const entityMap = {
        ReportExportJobEntity,
        ReportSavedViewEntity,
        ReportScheduleEntity,
        ReportScheduleRunEntity,
        UserEntity,
      };
      databaseService = Object.assign(Object.create(DatabaseService.prototype), {
        dataSource: db,
        entityMap,
        models: Object.fromEntries(
          Object.entries(entityMap).map(([name, entity]) => [name, db.getRepository(entity)]),
        ),
      }) as DatabaseService;
      exports = new ReportExportService(
        databaseService,
        new ReportService(new XlsxService(), new PdfService()),
        notifications as never,
      );
    }, 300_000);

    afterAll(async () => {
      vi.unstubAllEnvs();
      if (db?.isInitialized) await db.destroy();
      if (setup?.isInitialized) {
        await setup.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);
        await setup.destroy();
      }
    });

    it('runs every runnable report without SQL errors, scoped to the requester company', async () => {
      for (const type of Object.values(HelpdeskReportType)) {
        if (type === HelpdeskReportType.ARCHIVED_TICKETS) continue;
        const result = await reports.run(type, COMPANY, page());
        expect(result.total, type).toBe(result.list.length);
        for (const row of result.list) expect(JSON.stringify(row), type).not.toMatch(/Other/);
      }
      const other = await reports.run(HelpdeskReportType.ALL_TICKETS, OTHER_COMPANY, page());
      expect(other.list.map((row) => row.ticket_number)).toEqual(['HD999999']);
    });

    it('all tickets: rows, durations, labels, filters, columns and pagination', async () => {
      const all = await reports.run(HelpdeskReportType.ALL_TICKETS, COMPANY, page());
      expect(all.list.map((row) => row.ticket_number)).toEqual([
        'HD000001',
        'HD000002',
        'HD000003',
        'HD000004',
        'HD000005',
      ]);
      expect(all.list[0]).toMatchObject({
        title: 'Laptop not booting',
        ticket_category: 'HDCAT0001 > TEST - IT Support',
        employee_number: '1',
        ticket_raised_by: 'Shin Chan',
        ticket_raised_by_job_title: 'Software Engineer',
        priority: 'High',
        assigned_to: 'Nene Sakurada',
        escalation_reason: 'Not Escalated',
        expected_first_response_time: '8 hours',
        actual_first_response_time: '2 hours 37 minutes',
        time_since_escalation_mfrt: '-',
        expected_resolution_time: '2 days',
        actual_resolution_time: '-',
        ticket_status: 'Open',
        on_hold_for: '-',
        closed_on: null,
        closed_by: 'Not Available',
      });
      expect(all.list[1]).toMatchObject({
        ticket_status: 'On Hold',
        on_hold_for: '3 hours',
        on_hold_reason: 'Waiting for vendor',
        escalation_reason: 'First response time exceeded',
        time_since_escalation_mfrt: '1 hour',
      });
      expect(all.list[2]).toMatchObject({
        priority: 'NA',
        ticket_status: 'Closed',
        actual_resolution_time: '4 minutes',
      });
      expect(all.list[3]).toMatchObject({
        assigned_to: 'Unassigned',
        ticket_status: 'In Progress',
      });

      const run = (extra: Partial<HelpdeskReportRequestDTO>) =>
        reports
          .run(HelpdeskReportType.ALL_TICKETS, COMPANY, page(extra))
          .then((r) => r.list.map((row) => row.ticket_number));
      expect(await run({ status: 'ON_HOLD,IN_PROGRESS' })).toEqual(['HD000002', 'HD000004']);
      expect(await run({ status: 'CLOSED' })).toEqual(['HD000003', 'HD000005']);
      expect(await run({ priority: 'NA' })).toEqual(['HD000003']);
      expect(await run({ priority: 'HIGH,LOW' })).toEqual(['HD000001', 'HD000004']);
      expect(await run({ category_ids: FACILITIES })).toEqual(['HD000002', 'HD000004']);
      expect(await run({ date_preset: 'LAST_7_DAYS' as never })).toEqual([
        'HD000001',
        'HD000002',
        'HD000003',
      ]);
      expect(await run({ date_preset: 'LAST_30_DAYS' as never })).toHaveLength(4);
      expect(await run({ search: 'printer' })).toEqual(['HD000005']);
      expect(await run({ search: 'sakurada' })).toEqual([
        'HD000001',
        'HD000002',
        'HD000003',
        'HD000005',
      ]);
      await expect(
        run({ date_preset: 'LAST_7_DAYS' as never, from_date: '2026-01-01' }),
      ).rejects.toMatchObject({ status: 400 });
      await expect(run({ closing_reason_ids: RESOLVED })).rejects.toMatchObject({ status: 400 });

      const picked = await reports.run(
        HelpdeskReportType.ALL_TICKETS,
        COMPANY,
        page({ columns: 'ticket_raised_by,ticket_number', limit: 2, page: 2 }),
      );
      expect(picked).toMatchObject({ total: 5, pages: 3, page: 2, limit: 2 });
      expect(picked.list[0]).toEqual({
        ticket_raised_by: 'Shin Chan',
        ticket_raised_by_job_title: 'Software Engineer',
        ticket_number: 'HD000003',
      });
    });

    it('closed tickets: closing reason, CSAT and closing reason filter', async () => {
      const closed = await reports.run(HelpdeskReportType.CLOSED_TICKETS, COMPANY, page());
      expect(closed.list.map((row) => row.ticket_number)).toEqual(['HD000003', 'HD000005']);
      expect(closed.list[0]).toMatchObject({
        closing_reason: 'Issue resolved',
        csat_score: 5,
        csat_response: 'Very Satisfied',
        actual_resolution_time: '4 minutes',
        closed_on: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/),
      });
      expect(closed.list[1]).toMatchObject({ csat_score: null, csat_response: '' });
      const duplicate = await reports.run(
        HelpdeskReportType.CLOSED_TICKETS,
        COMPANY,
        page({ closing_reason_ids: DUPLICATE }),
      );
      expect(duplicate.list.map((row) => row.ticket_number)).toEqual(['HD000005']);
      const recent = await reports.run(
        HelpdeskReportType.CLOSED_TICKETS,
        COMPANY,
        page({ date_preset: 'LAST_1_YEAR' as never }),
      );
      expect(recent.list.map((row) => row.ticket_number)).toEqual(['HD000003']);
    });

    it('category summaries: first response, resolution and on-hold averages', async () => {
      const firstResponse = await reports.run(
        HelpdeskReportType.AVERAGE_FIRST_RESPONSE_TIME_BY_CATEGORY,
        COMPANY,
        page(),
      );
      // (157 + 0) / 2 minutes
      expect(firstResponse.list).toEqual([
        { category_name: 'TEST - IT Support', average_first_response_time: '1 hour 19 minutes' },
      ]);

      const resolution = await reports.run(
        HelpdeskReportType.AVERAGE_RESOLUTION_TIME_BY_CATEGORY,
        COMPANY,
        page(),
      );
      expect(resolution.list).toEqual([
        { category_name: 'TEST - IT Support', average_resolution_time: '1 day' }, // (4 + 2880) / 2
      ]);
      const recentResolution = await reports.run(
        HelpdeskReportType.AVERAGE_RESOLUTION_TIME_BY_CATEGORY,
        COMPANY,
        page({ date_preset: 'LAST_30_DAYS' as never }),
      );
      expect(recentResolution.list).toEqual([
        { category_name: 'TEST - IT Support', average_resolution_time: '4 minutes' },
      ]);

      const onHold = await reports.run(
        HelpdeskReportType.ON_HOLD_STATS_BY_CATEGORY,
        COMPANY,
        page(),
      );
      expect(onHold.list).toEqual([
        {
          category_name: 'TEST - Facilities',
          average_on_hold_time: '3 hours',
          total_tickets_on_hold: 1,
        },
      ]);
    });

    it('monthly trends and status × priority aggregates', async () => {
      const trends = await reports.run(
        HelpdeskReportType.MONTHLY_TRENDS_OF_TICKETS_CREATED,
        COMPANY,
        page(),
      );
      const sum = (key: string) => trends.list.reduce((total, row) => total + Number(row[key]), 0);
      expect(sum('total_high_priority_tickets_created')).toBe(1);
      expect(sum('total_medium_priority_tickets_created')).toBe(2);
      expect(sum('total_low_priority_tickets_created')).toBe(1);
      expect(sum('total_no_priority_tickets_created')).toBe(1);
      const latest = new Intl.DateTimeFormat('en-US', {
        timeZone: 'Asia/Kolkata',
        month: 'long',
      }).format(new Date(NOW));
      expect(trends.list[0].month).toBe(latest);
      expect(typeof trends.list[0].year).toBe('number');

      const byAssignee = await reports.run(
        HelpdeskReportType.TICKET_AGGREGATES_BY_ASSIGNEE,
        COMPANY,
        page(),
      );
      expect(byAssignee.list).toHaveLength(2);
      expect(byAssignee.list[0]).toMatchObject({
        assignee_employee_number: '2',
        assignee_name: 'Nene Sakurada',
        assignee_job_title: 'IT Admin',
        open_high_priority: 1,
        on_hold_medium_priority: 1,
        closed_no_priority: 1,
        closed_medium_priority: 1,
        in_progress_low_priority: 0,
        total_ticket: 4,
      });
      expect(byAssignee.list[1]).toMatchObject({
        assignee_name: 'Unassigned',
        in_progress_low_priority: 1,
        total_ticket: 1,
      });

      const byCategory = await reports.run(
        HelpdeskReportType.TICKET_AGGREGATES_BY_CATEGORY,
        COMPANY,
        page(),
      );
      expect(byCategory.list).toEqual([
        expect.objectContaining({
          category_name: 'TEST - Facilities',
          on_hold_medium_priority: 1,
          in_progress_low_priority: 1,
          total_ticket: 2,
        }),
        expect.objectContaining({
          category_name: 'TEST - IT Support',
          open_high_priority: 1,
          closed_no_priority: 1,
          closed_medium_priority: 1,
          total_ticket: 3,
        }),
      ]);
    });

    it('archived tickets: download only, closed at least two years ago', async () => {
      const requester = { company_id: COMPANY, user_id: RAISER };
      await expect(
        reports.run(HelpdeskReportType.ARCHIVED_TICKETS, COMPANY, page()),
      ).rejects.toMatchObject({ status: 400 });
      await expect(
        reports.exportRequest(
          HelpdeskReportType.ARCHIVED_TICKETS,
          requester,
          ReportExportFormat.XLSX,
          { to_date: new Date(NOW).toISOString().slice(0, 10) },
        ),
      ).rejects.toMatchObject({ status: 400 });
      expect(reports.reports().find((r) => r.type === 'archived-tickets')).toMatchObject({
        schedulable: false,
      });

      const job = await exports.start(
        requester,
        await reports.exportRequest(
          HelpdeskReportType.ARCHIVED_TICKETS,
          requester,
          ReportExportFormat.XLSX,
          {},
        ),
      );
      expect(job).toMatchObject({ status: ReportExportJobStatus.COMPLETED, row_count: 1 });
      const file = await exports.download(reports.module, requester, job.report_export_job_id);
      const workbook = new ExcelJS.Workbook();
      await workbook.xlsx.load(file.content as never);
      const sheet = workbook.worksheets[0];
      expect((sheet.getRow(1).values as unknown[]).slice(1)).toEqual(
        reports.columns(HelpdeskReportType.ARCHIVED_TICKETS).map((column) => column.label),
      );
      const values = JSON.stringify(sheet.getSheetValues());
      expect(values).toContain('Old printer');
      expect(values).toContain('Duplicate issue');
      expect(values).toMatch(/\d{2} [A-Z][a-z]{2} \d{4}/); // "17 Dec 2023"
    });

    it('slow downloads answer "in progress", then notify and become downloadable', async () => {
      vi.stubEnv('REPORT_EXPORT_SYNC_WAIT_MS', '0');
      notifications.sendPushNotification.mockClear();
      const requester = { company_id: COMPANY, user_id: RAISER };
      const request = await reports.exportRequest(
        HelpdeskReportType.ALL_TICKETS,
        requester,
        ReportExportFormat.PDF,
        { date_preset: 'LAST_30_DAYS' },
        ['ticket_number', 'title', 'ticket_status'],
      );
      let release!: () => void;
      const gate = new Promise<void>((resolve) => (release = resolve));
      const job = await exports.start(requester, {
        ...request,
        rows: async () => {
          await gate;
          return request.rows();
        },
      });
      expect(job.status).not.toBe(ReportExportJobStatus.COMPLETED);
      expect(job).toMatchObject({
        download_ready: false,
        message: 'Your report is being generated. We will notify you when it is ready to download.',
      });

      release();
      let done = job;
      for (let i = 0; i < 100 && done.status !== ReportExportJobStatus.COMPLETED; i++) {
        await new Promise((resolve) => setTimeout(resolve, 50));
        done = await exports.get(reports.module, requester, job.report_export_job_id);
      }
      expect(done).toMatchObject({
        status: ReportExportJobStatus.COMPLETED,
        row_count: 4,
        download_ready: true,
      });
      await vi.waitFor(() => expect(notifications.sendPushNotification).toHaveBeenCalledTimes(1));
      const pdf = await exports.download(reports.module, requester, job.report_export_job_id);
      expect(pdf.content.subarray(0, 4).toString()).toBe('%PDF');
      vi.unstubAllEnvs();
    });

    it('saves and renames views; schedules offer only schedulable reports', async () => {
      const owner = { company_id: COMPANY, user_id: RAISER };
      const views = new ReportSavedViewService(databaseService);
      const view = await views.create(reports, owner, {
        report_type: HelpdeskReportType.ALL_TICKETS,
        name: 'Open IT tickets',
        filters: { status: 'OPEN', category_ids: IT, date_preset: 'LAST_30_DAYS' },
        columns: ['ticket_number', 'title', 'priority'],
        show_column_filters: true,
      } as never);
      const renamed = await views.update(reports, owner, view.report_saved_view_id, {
        name: 'Open IT tickets (renamed)',
      });
      expect(renamed).toMatchObject({
        name: 'Open IT tickets (renamed)',
        filters: { status: 'OPEN', category_ids: IT, date_preset: 'LAST_30_DAYS' },
        columns: ['ticket_number', 'title', 'priority'],
      });
      await expect(
        views.create(reports, owner, {
          report_type: HelpdeskReportType.ALL_TICKETS,
          name: 'Bad column',
          columns: ['nope'],
        } as never),
      ).rejects.toMatchObject({ status: 400 });

      const schedules = new ReportScheduleService(databaseService, views);
      const options = schedules.options(reports);
      expect(options.reports.map((r) => r.report_type)).not.toContain('archived-tickets');
      expect(options.reports).toHaveLength(8);

      const created = await schedules.create(reports, owner, {
        report_type: HelpdeskReportType.ALL_TICKETS,
        name: 'All Tickets - Weekly',
        frequency: ReportScheduleFrequency.WEEKLY,
        day_of_week: 1,
        run_time: '09:00',
        time_zone: 'Asia/Kolkata',
        recipient_user_ids: [AGENT],
        email_subject: 'Helpdesk summary',
        report_saved_view_id: view.report_saved_view_id,
      } as never);
      expect(created.filters).toEqual({
        status: 'OPEN',
        category_ids: IT,
        date_preset: 'LAST_30_DAYS',
      });
      await expect(
        schedules.create(reports, owner, {
          report_type: HelpdeskReportType.ARCHIVED_TICKETS,
          name: 'Archive',
          frequency: ReportScheduleFrequency.DAILY,
          run_time: '00:00',
          time_zone: 'Asia/Kolkata',
          recipient_user_ids: [AGENT],
          email_subject: 'Archive',
        } as never),
      ).rejects.toMatchObject({ status: 400 });
    });
  },
);
