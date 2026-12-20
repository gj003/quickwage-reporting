import * as fs from 'fs';
import * as path from 'path';
import ExcelJS from 'exceljs';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { DataSource } from 'typeorm';
import { applyAdditions } from '../../../scripts/apply-initial-schema.cjs';
import { DatabaseService } from '../../database/database.service';
import { ReportExportJobEntity } from '../../database/entities/report-export-job.entity';
import { PdfService } from '../../common/pdf/pdf.service';
import { XlsxService } from '../../common/xlsx/xlsx.service';
import { ReportService } from '../report.service';
import { ExpenseReportType, type ExpenseReportRequestDTO } from './dto/expense-report.dto';
import { ReportExportFormat, ReportExportJobStatus } from '../platform/dto/report-export-job.dto';
import { ReportProviderRegistry } from '../platform/report-provider.registry';
import { ExpenseReportService } from './expense-report.service';
import { ReportExportService } from '../platform/report-export.service';
import { ReportSavedViewEntity } from '../../database/entities/report-saved-view.entity';
import { ReportScheduleEntity } from '../../database/entities/report-schedule.entity';
import { ReportScheduleRunEntity } from '../../database/entities/report-schedule-run.entity';
import { UserEntity } from '../../database/entities/user.entity';
import { ReportSavedViewService } from '../platform/report-saved-view.service';
import { ReportScheduleService } from '../platform/report-schedule.service';
import { ReportScheduleRunnerService } from '../platform/report-schedule-runner.service';
import { ReportScheduleFrequency } from '../platform/dto/report-schedule.dto';

// entity-mapping require()s TS entity files, which Vitest cannot; entities are
// imported below instead.
vi.mock('../../database/entity-mapping', () => ({ allEntities: [], entityMapping: {} }));

/**
 * Runs every expense report's SQL against a real PostgreSQL schema built from
 * all entities by the additive deployment script. Opt-in:
 * REPORTING_POSTGRES_TESTS=1 REPORTING_TEST_DATABASE_URL=postgres://.../<name containing "test">
 */
const COMPANY = '22222222-2222-4222-8222-222222222222';
const OTHER_COMPANY = '44444444-4444-4444-8444-444444444444';
const EMPLOYEE = '11111111-1111-4111-8111-111111111111';
const APPROVER = '55555555-5555-4555-8555-555555555555';
const OTHER_EMPLOYEE = '33333333-3333-4333-8333-333333333333';
const PROJECT = '66666666-6666-4666-8666-666666666666';
const LEGAL_ENTITY = '77777777-7777-4777-8777-777777777777';
const CATEGORY = '88888888-8888-4888-8888-888888888888';
const CLAIM_PAID = 'aaaaaaaa-0000-4000-8000-000000000001';
const CLAIM_APPROVED = 'aaaaaaaa-0000-4000-8000-000000000002';
const CLAIM_DRAFT = 'aaaaaaaa-0000-4000-8000-000000000003';
const CLAIM_SUBMITTED = 'aaaaaaaa-0000-4000-8000-000000000004';
const CLAIM_OTHER_COMPANY = 'aaaaaaaa-0000-4000-8000-000000000005';
const ITEM_PAID = 'bbbbbbbb-0000-4000-8000-000000000001';
const ADVANCE = 'cccccccc-0000-4000-8000-000000000001';
const TRAVEL = 'dddddddd-0000-4000-8000-000000000001';

const page = (extra: Partial<ExpenseReportRequestDTO> = {}) =>
  ({ page: 1, limit: 50, ...extra }) as ExpenseReportRequestDTO;

describe.skipIf(process.env.REPORTING_POSTGRES_TESTS !== '1')(
  'expense reports on PostgreSQL',
  () => {
    let setup: DataSource;
    let db: DataSource;
    let reports: ExpenseReportService;
    let exports: ReportExportService;
    let databaseService: DatabaseService;
    const notifications = { sendPushNotification: vi.fn().mockResolvedValue({ status: 'sent' }) };
    const schema = `expense_reports_test_${process.pid}`;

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

      // Entities are imported one by one: their relations are circular.
      const dir = path.join(__dirname, '../../database/entities');
      const entities: unknown[] = [];
      for (const file of fs
        .readdirSync(dir)
        .filter((f) => f.endsWith('.entity.ts'))
        .sort())
        entities.push(...Object.values(await import(path.join(dir, file))));

      setup = await new DataSource({ type: 'postgres', url }).initialize();
      await setup.query(`CREATE SCHEMA "${schema}"`);
      // search_path on every pooled connection, so the report SQL's unqualified
      // table names resolve to the test schema.
      db = await new DataSource({
        type: 'postgres',
        url,
        schema,
        entities: entities as never,
        synchronize: false,
        extra: { options: `-c search_path=${schema},public` },
      }).initialize();
      await applyAdditions(db);

      // --- org --------------------------------------------------------------------
      for (const id of [COMPANY, OTHER_COMPANY])
        await insert('companies', { id, company_code: `C-${id.slice(0, 4)}` });
      await insert('legal_entity', {
        legal_entity_id: LEGAL_ENTITY,
        organization_id: COMPANY,
        legal_entity_code: 'LE1',
        registered_company_name: 'Keka',
        entity_type: 'PRIVATE',
        created_by: 'test',
      });
      await insert('business_units', {
        id: 1,
        name: 'Bengal Unit',
        company_id: COMPANY,
        legal_entity_id: LEGAL_ENTITY,
      });
      await insert('departments', { id: 3, name: 'HR', company_id: COMPANY, business_unit_id: 1 });
      await insert('hrms_address', { id: 2, title: 'TechNova Solutions', company_id: COMPANY });
      await insert('cost_centers', {
        id: 7,
        cost_center_code: 'CC7',
        name: 'Corporate Finance',
        company_id: COMPANY,
      });

      // --- people -------------------------------------------------------------------
      const people = [
        [EMPLOYEE, COMPANY, '1', 'Shin', 'Chan'],
        [APPROVER, COMPANY, '2', 'Nene', 'Sakurada'],
        [OTHER_EMPLOYEE, OTHER_COMPANY, '1', 'Other', 'Tenant'],
      ] as const;
      for (const [user_id, company_id, emp_id, first_name, last_name] of people) {
        await insert('user', { user_id, company_id, emp_id, email: `${first_name}@test.local` });
        await insert('user_info', { user_id, first_name, last_name });
        await insert('job_details', {
          user_id,
          ...(company_id === COMPANY
            ? {
                department_id: 3,
                business_unit_id: 1,
                work_location_id: 2,
                legal_entity_id: LEGAL_ENTITY,
              }
            : {}),
        });
      }
      await insert('bank-details', {
        user_id: EMPLOYEE,
        company_id: COMPANY,
        account_number: '29580000000000',
        ifsc_code: 'punb0295800',
        bank_name: 'PNB',
      });
      await insert('expense_categories', {
        expense_category_id: CATEGORY,
        category_name: 'Air travel',
        category_code: 'AT',
        company_id: COMPANY,
      });

      // --- claims ---------------------------------------------------------------------
      const claims = [
        [CLAIM_PAID, COMPANY, EMPLOYEE, 'EXPCLM_0134', 'TEST 01 - Pune to Delhi', 'PAID', 125, 125],
        [CLAIM_APPROVED, COMPANY, EMPLOYEE, 'EXPCLM_0140', 'TEST 05 - Pending', 'APPROVED', 61, 61],
        [CLAIM_DRAFT, COMPANY, EMPLOYEE, 'EXPCLM_0150', 'Draft claim', 'DRAFT', 10, 10],
        [
          CLAIM_SUBMITTED,
          COMPANY,
          EMPLOYEE,
          'EXPCLM_0141',
          'TEST 06 - Waiting',
          'SUBMITTED',
          72,
          70,
        ],
        [CLAIM_OTHER_COMPANY, OTHER_COMPANY, OTHER_EMPLOYEE, 'EXPCLM_9999', 'Other', 'PAID', 9, 9],
      ] as const;
      for (const [id, company_id, employee_id, code, title, status, total, payable] of claims) {
        await insert('expense_claims', {
          expense_claim_id: id,
          company_id,
          employee_id,
          expense_claim_code: code,
          claim_title: title,
          status,
          total_amount: total,
          total_payable_amount: payable,
          created_at: '2026-12-15T10:00:00Z',
        });
        if (status !== 'DRAFT')
          await insert('expense_claim_status_logs', {
            company_id,
            expense_claim_id: id,
            from_status: 'DRAFT',
            to_status: 'IN_APPROVAL',
            created_at: '2026-12-16T06:00:00Z',
          });
      }
      await insert('expense_claim_approval_logs', {
        company_id: COMPANY,
        expense_claim_id: CLAIM_PAID,
        approver_user_id: APPROVER,
        action: 'APPROVED',
        remarks: 'TEST ONLY - simulated',
        created_at: '2026-12-16T07:00:00Z',
      });
      await insert('expense_claim_payments', {
        company_id: COMPANY,
        expense_claim_id: CLAIM_PAID,
        payment_status: 'PAID',
        payment_mode: 'OUTSIDE_PAYROLL',
        payment_date: '2026-12-16',
      });
      await insert('expense_claim_payments', {
        company_id: COMPANY,
        expense_claim_id: CLAIM_APPROVED,
        payment_status: 'PENDING',
        payment_mode: 'OUTSIDE_PAYROLL',
        payment_date: '2026-12-16',
      });
      await insert('expense_claim_payments', {
        company_id: OTHER_COMPANY,
        expense_claim_id: CLAIM_OTHER_COMPANY,
        payment_status: 'PAID',
        payment_mode: 'OUTSIDE_PAYROLL',
        payment_date: '2026-12-16',
      });

      await insert('expense_claim_items', {
        expense_claim_item_id: ITEM_PAID,
        company_id: COMPANY,
        employee_id: EMPLOYEE,
        expense_claim_id: CLAIM_PAID,
        expense_category_id: CATEGORY,
        expense_title: 'Flight to Delhi',
        expense_date: '2026-12-04',
        currency: 'INR',
        amount: 125,
        payable_amount: 125,
        comment: 'Synthetic report',
        project_id: PROJECT,
        cost_center_id: '7',
      });
      await insert('expense_claim_items', {
        company_id: COMPANY,
        employee_id: EMPLOYEE,
        expense_claim_id: CLAIM_DRAFT,
        expense_category_id: CATEGORY,
        expense_title: 'Draft item',
        expense_date: '2026-12-05',
        currency: 'INR',
        amount: 10,
        payable_amount: 10,
        project_id: PROJECT,
        cost_center_id: '7',
      });
      for (const [field_name, field_value] of [
        ['Travel From', 'Pune Airport, Pune'],
        ['Travel To', 'Indira Gandhi International Airport'],
        ['Trip Type', 'One Way'],
        ['Mode of Travel', 'Air'],
        ['Class of Travel', 'Economy'],
        ['From Date', '2026-12-01'],
        ['Project Name', 'TEST - Expense Allocation'],
      ])
        await insert('expense_claim_custom_field_values', {
          company_id: COMPANY,
          expense_claim_item_id: ITEM_PAID,
          field_name,
          field_value,
        });
      await insert('expense_claim_receipts', {
        company_id: COMPANY,
        expense_claim_item_id: ITEM_PAID,
        file_url: 's3://bucket/receipt.pdf',
      });

      // --- advances & travel -----------------------------------------------------------
      await insert('expense_advance_requests', {
        expense_advance_request_id: ADVANCE,
        company_id: COMPANY,
        employee_id: EMPLOYEE,
        expense_advance_request_code: 'ADVREQ_0132',
        requested_amount: 101,
        status: 'PAID',
        payment_mode: 'OUTSIDE_PAYROLL',
        payment_date: '2026-12-16',
        remarks: 'TEST ONLY - synthetic',
        created_at: '2026-12-16T05:00:00Z',
      });
      await insert('expense_advance_status_logs', {
        company_id: COMPANY,
        expense_advance_request_id: ADVANCE,
        from_status: 'APPROVED',
        to_status: 'PAID',
        action_by: APPROVER,
        note: 'Paid by finance',
        created_at: '2026-12-16T05:30:00Z',
      });
      await insert('expense_advance_settlements', {
        company_id: COMPANY,
        expense_advance_request_id: ADVANCE,
        settled_amount: 101,
        status: 'PENDING',
        created_at: '2026-12-16T08:00:00Z',
      });
      for (const [id, status] of [
        [TRAVEL, 'APPROVED'],
        ['dddddddd-0000-4000-8000-000000000002', 'SUBMITTED'],
      ] as const)
        await insert('employee_travel_requests', {
          employee_travel_request_id: id,
          user_id: EMPLOYEE,
          travel_title: 'TEST 03 - Travel Desk simulation',
          purpose_of_travel: 'Client visit',
          travel_type: 'DOMESTIC',
          urgency_level: 'NORMAL',
          start_date: '2026-12-21',
          end_date: '2026-12-24',
          estimated_budget: 25000,
          business_justification: 'Testing',
          status,
          created_at: '2026-12-16T04:00:00Z',
        });
      // HRMS keys destinations by employee_travel_request_id, so one row per request.
      for (const city of ['Delhi'])
        await insert('employee_travel_destinations', {
          employee_travel_request_id: TRAVEL,
          city,
          country: 'India',
          arrival_date: '2026-12-21',
          departure_date: '2026-12-22',
        });

      reports = new ExpenseReportService(db);
      // The real DatabaseService wrappers over the test schema's repositories.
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
      // The schedule owner holds the expense report permission.
      await insert('roles', {
        id: 1,
        name: 'Expense Admin',
        company_id: COMPANY,
        status: 'active',
        permissions: JSON.stringify({ EXPENSE: { VIEW_EXPENSE_DASHBOARD: true } }),
      });
      await insert('user_roles', { user_id: EMPLOYEE, role_id: 1 });
      exports = new ReportExportService(
        databaseService,
        new ReportService(new XlsxService(), new PdfService()),
        notifications as never,
      );
    }, 300_000);

    afterAll(async () => {
      if (db?.isInitialized) await db.destroy();
      if (setup?.isInitialized) {
        await setup.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);
        await setup.destroy();
      }
    });

    it('runs every report without SQL errors and only returns the requester company', async () => {
      for (const type of Object.values(ExpenseReportType)) {
        const result = await reports.run(type, COMPANY, page());
        expect(result.total, type).toBe(result.list.length);
        for (const row of result.list) expect(JSON.stringify(row)).not.toContain('Other');
      }
      const other = await reports.run(ExpenseReportType.EXPENSE_CLAIMS, OTHER_COMPANY, page());
      expect(other.list.map((row) => row.claim_number)).toEqual(['EXPCLM_9999']);
    });

    it('expense claims: rows, labels, status/payment-mode/search/date filters and pagination', async () => {
      const all = await reports.run(ExpenseReportType.EXPENSE_CLAIMS, COMPANY, page());
      expect(all.total).toBe(3); // the draft is excluded
      const paid = all.list.find((row) => row.claim_number === 'EXPCLM_0134')!;
      expect(paid).toMatchObject({
        employee_number: '1',
        employee_name: 'Shin Chan',
        business_unit: 'Bengal Unit',
        department: 'HR',
        location: 'TechNova Solutions',
        status: 'Paid',
        submitted_on: '2026-12-16',
        total_amount: 125,
        currency: 'INR',
        action_taken_by: 'Nene Sakurada',
        action_taken_on: '2026-12-16',
        reason: 'TEST ONLY - simulated',
        payment_mode: 'Outside Payroll',
        pay_date: '2026-12-16',
      });
      expect(all.list.find((row) => row.claim_number === 'EXPCLM_0141')).toMatchObject({
        status: 'Waiting for approval',
        payment_mode: 'None',
      });

      const byStatus = (status: string) =>
        reports.run(ExpenseReportType.EXPENSE_CLAIMS, COMPANY, page({ status }));
      expect((await byStatus('PAID')).list.map((r) => r.claim_number)).toEqual(['EXPCLM_0134']);
      expect((await byStatus('WAITING_FOR_APPROVAL')).list.map((r) => r.claim_number)).toEqual([
        'EXPCLM_0141',
      ]);
      const none = await reports.run(
        ExpenseReportType.EXPENSE_CLAIMS,
        COMPANY,
        page({ payment_mode: 'NONE' }),
      );
      expect(none.list.map((r) => r.claim_number)).toEqual(['EXPCLM_0141']);
      const search = await reports.run(
        ExpenseReportType.EXPENSE_CLAIMS,
        COMPANY,
        page({ search: 'pune to' }),
      );
      expect(search.list.map((r) => r.claim_number)).toEqual(['EXPCLM_0134']);
      const wildcard = await reports.run(
        ExpenseReportType.EXPENSE_CLAIMS,
        COMPANY,
        page({ search: '%' }),
      );
      expect(wildcard.total).toBe(0); // LIKE wildcards are matched literally
      const outside = await reports.run(
        ExpenseReportType.EXPENSE_CLAIMS,
        COMPANY,
        page({ from_date: '2026-11-01', to_date: '2026-11-30' }),
      );
      expect(outside.total).toBe(0);
      const inside = await reports.run(
        ExpenseReportType.EXPENSE_CLAIMS,
        COMPANY,
        page({ from_date: '2026-12-16', to_date: '2026-12-16' }),
      );
      expect(inside.total).toBe(3);

      const page2 = await reports.run(
        ExpenseReportType.EXPENSE_CLAIMS,
        COMPANY,
        page({ page: 2, limit: 2 }),
      );
      expect(page2).toMatchObject({ total: 3, page: 2, limit: 2, pages: 2 });
      expect(page2.list).toHaveLength(1);
    });

    it('org filters narrow the employees', async () => {
      const match = await reports.run(
        ExpenseReportType.EXPENSE_CLAIMS,
        COMPANY,
        page({
          department_ids: '3',
          business_unit_ids: '1',
          location_ids: '2',
          legal_entity_ids: LEGAL_ENTITY,
        }),
      );
      expect(match.total).toBe(3);
      const miss = await reports.run(
        ExpenseReportType.EXPENSE_CLAIMS,
        COMPANY,
        page({ department_ids: '99' }),
      );
      expect(miss.total).toBe(0);
    });

    it('breakup, project-wise and cost-center-wise read items and their custom fields', async () => {
      const breakup = await reports.run(ExpenseReportType.EXPENSE_CLAIM_BREAKUP, COMPANY, page());
      expect(breakup.list).toHaveLength(1); // draft claim items excluded
      expect(breakup.list[0]).toMatchObject({
        claim_number: 'EXPCLM_0134',
        claim_title: 'TEST 01 - Pune to Delhi',
        expense_title: 'Flight to Delhi',
        date_of_expense: '2026-12-04',
        expense_category: 'Air travel',
        expense_code: 'AT',
        amount_of_expense: 125,
        travel_from: 'Pune Airport, Pune',
        travel_to: 'Indira Gandhi International Airport',
        trip_type: 'One Way',
        mode_of_travel: 'Air',
        class_of_travel: 'Economy',
        from_date: '2026-12-01',
        to_date: null,
        number_of_receipts: 1,
        claim_action_taken_by: 'Nene Sakurada',
      });

      const projects = await reports.run(ExpenseReportType.PROJECT_WISE_EXPENSES, COMPANY, page());
      expect(projects.list[0]).toMatchObject({
        project: 'TEST - Expense Allocation',
        project_code: 'Not Available',
      });
      const otherProject = await reports.run(
        ExpenseReportType.PROJECT_WISE_EXPENSES,
        COMPANY,
        page({ project_ids: '99999999-9999-4999-8999-999999999999' }),
      );
      expect(otherProject.total).toBe(0);

      const costCenters = await reports.run(
        ExpenseReportType.COST_CENTER_WISE_EXPENSES,
        COMPANY,
        page({ cost_center_ids: '7' }),
      );
      expect(costCenters.list[0]).toMatchObject({ cost_center: 'Corporate Finance' });
    });

    it('paid / yet-to-be-paid outside payroll and category summary', async () => {
      const paid = await reports.run(
        ExpenseReportType.EXPENSE_CLAIMS_PAID_OUTSIDE_PAYROLL,
        COMPANY,
        page({ from_date: '2026-12-16', to_date: '2026-12-16' }),
      );
      expect(paid.list).toEqual([
        expect.objectContaining({
          claim_number: 'EXPCLM_0134',
          claimed_amount: 125,
          approved_amount: 125,
          disallowed_amount: 0,
        }),
      ]);

      const unpaid = await reports.run(
        ExpenseReportType.EXPENSE_CLAIMS_YET_TO_BE_PAID_OUTSIDE_PAYROLL,
        COMPANY,
        page(),
      );
      expect(unpaid.list).toEqual([
        expect.objectContaining({
          claim_number: 'EXPCLM_0140',
          bank_account: '29580000000000',
          ifsc_code: 'punb0295800',
          total_amount: 61,
        }),
      ]);

      const summary = await reports.run(
        ExpenseReportType.EXPENSE_CATEGORY_SUMMARY,
        COMPANY,
        page(),
      );
      expect(summary).toMatchObject({ total: 1 });
      expect(summary.list[0]).toMatchObject({
        employee_name: 'Shin Chan',
        expense_category: 'Air travel',
        expense_code: 'AT',
        total_amount: 125,
        currency: 'INR',
        total_expenses: 1,
      });
      const kwd = await reports.run(
        ExpenseReportType.EXPENSE_CATEGORY_SUMMARY,
        COMPANY,
        page({ currency: 'KWD' }),
      );
      expect(kwd.total).toBe(0);
    });

    it('advances, settlements and travel desk history', async () => {
      const advances = await reports.run(ExpenseReportType.ADVANCE_REQUESTS, COMPANY, page());
      expect(advances.list[0]).toMatchObject({
        claim_number: 'ADVREQ_0132',
        note_or_comment: 'TEST ONLY - synthetic',
        status: 'Paid',
        requested_amount: 101,
        action_taken_by: 'Nene Sakurada',
        reason: 'Paid by finance',
        payment_mode: 'Outside Payroll',
        pay_date: '2026-12-16',
        advance_category: 'Not Available',
      });

      const settlements = await reports.run(ExpenseReportType.ADVANCE_SETTLEMENTS, COMPANY, page());
      expect(settlements.list[0]).toMatchObject({
        claim_number: 'ADVREQ_0132',
        amount_on_receipts: 101,
        balance_amount: 0,
        status: 'Waiting for approval',
        paid_mode: 'Outside Payroll',
        action_taken_by: 'Not Available', // no action after the settlement was raised
        payment_mode: 'None',
      });

      const travel = await reports.run(
        ExpenseReportType.TRAVEL_DESK_BOOKING_HISTORY,
        COMPANY,
        page(),
      );
      expect(travel.list).toEqual([
        expect.objectContaining({
          advance_request_details: 'TEST 03 - Travel Desk simulation',
          booking_amount: 25000,
          confirmed_bookings: '1/1',
          status: 'Approved',
        }),
      ]);
    });

    it('exports xlsx and pdf files with labelled columns and formatted amounts', async () => {
      const requester = { company_id: COMPANY, user_id: EMPLOYEE };
      const xlsxJob = await exports.start(
        requester,
        await reports.exportRequest(
          ExpenseReportType.EXPENSE_CLAIMS,
          requester,
          ReportExportFormat.XLSX,
          {
            status: 'PAID,APPROVED',
          },
        ),
      );
      expect(xlsxJob).toMatchObject({
        status: ReportExportJobStatus.COMPLETED,
        row_count: 2,
        download_ready: true,
        filters: { status: 'PAID,APPROVED' },
      });
      const xlsx = await exports.download(reports.module, requester, xlsxJob.report_export_job_id);
      const workbook = new ExcelJS.Workbook();
      await workbook.xlsx.load(xlsx.content as never);
      const sheet = workbook.worksheets[0];
      const header = (sheet.getRow(1).values as unknown[]).slice(1);
      expect(header).toContain('Claim Number');
      expect(header).not.toContain('Currency');
      expect(sheet.rowCount).toBe(3);
      const values = JSON.stringify(sheet.getSheetValues());
      expect(values).toContain('INR 125');
      expect(values).toContain('16 Dec, 2026');

      const pdfJob = await exports.start(
        requester,
        await reports.exportRequest(
          ExpenseReportType.EXPENSE_CLAIMS,
          requester,
          ReportExportFormat.PDF,
          { status: 'REJECTED' }, // no rows: still a valid file
        ),
      );
      expect(pdfJob).toMatchObject({ status: ReportExportJobStatus.COMPLETED, row_count: 0 });
      const pdf = await exports.download(reports.module, requester, pdfJob.report_export_job_id);
      expect(pdf.content.subarray(0, 4).toString()).toBe('%PDF');

      await expect(
        exports.download(
          reports.module,
          { company_id: OTHER_COMPANY, user_id: OTHER_EMPLOYEE },
          pdfJob.report_export_job_id,
        ),
      ).rejects.toMatchObject({ status: 404 });
      expect(notifications.sendPushNotification).not.toHaveBeenCalled(); // finished in time

      const listed = await exports.list(reports.module, requester, {
        page: 1,
        limit: 1,
        search: 'claim',
        status: ReportExportJobStatus.COMPLETED,
      } as never);
      expect(listed).toMatchObject({ total: 2, pages: 2 });
      expect(listed.list).toHaveLength(1);

      await exports.remove(reports.module, requester, pdfJob.report_export_job_id);
      await expect(
        exports.get(reports.module, requester, pdfJob.report_export_job_id),
      ).rejects.toMatchObject({
        status: 404,
      });
      const [deleted] = await db.query(
        `SELECT deleted_at FROM report_export_jobs WHERE report_export_job_id = $1`,
        [pdfJob.report_export_job_id],
      );
      expect(deleted.deleted_at).toBeInstanceOf(Date); // soft delete keeps the row
    });

    it('manages report_export_jobs timestamps in the database for direct SQL', async () => {
      const [row] = await db.query(
        `INSERT INTO report_export_jobs
         (report_export_job_code, company_id, user_id, module, report_type, report_title, format)
       VALUES ('EXPRPT_SQL', $1, $2, 'EXPENSE', 'expense-claims', 'Expense Claim', 'xlsx')
       RETURNING report_export_job_id, created_at, updated_at, deleted_at, status, filters`,
        [COMPANY, EMPLOYEE],
      );
      expect(row.created_at).toBeInstanceOf(Date);
      expect(row.updated_at).toBeInstanceOf(Date);
      expect(row.deleted_at).toBeNull();
      expect(row).toMatchObject({ status: 'QUEUED', filters: {} });

      // TypeORM returns [rows, affectedCount] for UPDATE ... RETURNING.
      const [[updated]] = await db.query(
        `UPDATE report_export_jobs SET status = 'FAILED' WHERE report_export_job_id = $1
       RETURNING created_at, updated_at`,
        [row.report_export_job_id],
      );
      expect(updated.updated_at.getTime()).toBeGreaterThan(row.updated_at.getTime());
      expect(updated.created_at.getTime()).toBe(row.created_at.getTime());
    });

    it('saves views and sends due schedules exactly once across concurrent runners', async () => {
      const owner = { company_id: COMPANY, user_id: EMPLOYEE };
      const views = new ReportSavedViewService(databaseService);
      const view = await views.create(reports, owner, {
        report_type: ExpenseReportType.EXPENSE_CLAIMS,
        name: 'Paid claims',
        filters: { status: 'PAID' },
        columns: ['claim_number', 'total_amount'],
        is_default: true,
      } as never);
      const renamed = await views.update(reports, owner, view.report_saved_view_id, {
        name: 'Paid (renamed)',
      });
      expect(renamed).toMatchObject({ name: 'Paid (renamed)', is_default: true });

      const schedules = new ReportScheduleService(databaseService, views);
      const recipients = await schedules.recipients(COMPANY, {
        page: 1,
        limit: 10,
        search: 'nene',
      } as never);
      expect(recipients.list).toEqual([
        expect.objectContaining({
          user_id: APPROVER,
          name: 'Nene Sakurada',
          email: 'Nene@test.local',
        }),
      ]);
      const created = await schedules.create(reports, owner, {
        report_type: ExpenseReportType.EXPENSE_CLAIMS,
        name: 'Paid claims - Daily',
        frequency: ReportScheduleFrequency.DAILY,
        run_time: '00:00',
        time_zone: 'Asia/Kolkata',
        recipient_user_ids: [APPROVER],
        email_subject: 'Email report scheduled',
        report_saved_view_id: view.report_saved_view_id,
      } as never);
      expect(created.filters).toEqual({ status: 'PAID' });
      await expect(
        schedules.create(reports, owner, {
          report_type: ExpenseReportType.EXPENSE_CLAIMS,
          name: 'Cross-company recipient',
          frequency: ReportScheduleFrequency.DAILY,
          run_time: '00:00',
          time_zone: 'Asia/Kolkata',
          recipient_user_ids: [OTHER_EMPLOYEE],
          email_subject: 'Email report scheduled',
        } as never),
      ).rejects.toMatchObject({ status: 400 });

      // Make it due, then race two runners (two API instances).
      await db.query(
        `UPDATE report_schedules SET next_run_at = now() - interval '1 minute' WHERE report_schedule_id = $1`,
        [created.report_schedule_id],
      );
      const mail = { sendMail: vi.fn().mockResolvedValue({ messageId: 'm' }) };
      const registry = new ReportProviderRegistry();
      registry.register(reports);
      const runner = () =>
        new ReportScheduleRunnerService(
          databaseService,
          registry,
          exports,
          schedules,
          mail as never,
        );
      const processed = await Promise.all([runner().tick(), runner().tick()]);
      expect(processed.reduce((a, b) => a + b, 0)).toBe(1);
      expect(mail.sendMail).toHaveBeenCalledTimes(1);
      expect(mail.sendMail.mock.calls[0][0]).toMatchObject({
        to: ['Nene@test.local'],
        attachments: [
          expect.objectContaining({ filename: expect.stringMatching(/^expense-claims-.*\.xlsx$/) }),
        ],
      });

      const logs = await schedules.logs(reports, owner, created.report_schedule_id, {
        page: 1,
        limit: 10,
      } as never);
      expect(logs.list).toEqual([
        expect.objectContaining({ status: 'SENT', row_count: 1, recipient_count: 1 }),
      ]);
      expect(logs.next_trigger_at!.getTime()).toBeGreaterThan(Date.now());
      expect(logs.created_by).toBe('Shin Chan');
      expect(await runner().tick()).toBe(0); // not due again until the next slot
    });

    it('adds updated_at triggers to the new view and schedule tables', async () => {
      const triggers = await db.query(
        `SELECT DISTINCT event_object_table AS t FROM information_schema.triggers
         WHERE trigger_schema = $1 AND event_object_table = ANY($2) ORDER BY 1`,
        [
          schema,
          ['report_export_jobs', 'report_saved_views', 'report_schedule_runs', 'report_schedules'],
        ],
      );
      expect(triggers.map((r: { t: string }) => r.t)).toEqual([
        'report_export_jobs',
        'report_saved_views',
        'report_schedule_runs',
        'report_schedules',
      ]);
    });

    it('re-applying the schema is a no-op that keeps existing rows', async () => {
      const before = await db.query(`SELECT count(*)::int AS n FROM report_export_jobs`);
      expect(await applyAdditions(db)).toEqual({ tables: 0, columns: 0 });
      const after = await db.query(`SELECT count(*)::int AS n FROM report_export_jobs`);
      expect(after[0].n).toBe(before[0].n);
    }, 120_000);
  },
);
