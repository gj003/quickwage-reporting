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
import { ReportExportService } from '../platform/report-export.service';
import { PayrollMonth } from '../payroll-run/dto/payroll-run-report.dto';
import {
  ComponentClaimReportType as T,
  type ComponentClaimReportRequestDTO,
} from './dto/component-claim-report.dto';
import { ComponentClaimReportService } from './component-claim-report.service';

// entity-mapping require()s TS entity files, which Vitest cannot; entities are
// imported below instead.
vi.mock('../../database/entity-mapping', () => ({ allEntities: [], entityMapping: {} }));

/**
 * Runs the component claim reports' SQL against a real PostgreSQL schema.
 * Opt-in: REPORTING_POSTGRES_TESTS=1 REPORTING_TEST_DATABASE_URL=postgres://.../<name containing "test">
 */
const COMPANY = '22222222-2222-4222-8222-222222222222';
const OTHER_COMPANY = '44444444-4444-4444-8444-444444444444';
const KISHORE = '11111111-1111-4111-8111-111111111111';
const RAJ = '11111111-1111-4111-8111-111111111112';
const MAHESH = '55555555-5555-4555-8555-555555555555';
const OTHER_EMPLOYEE = '33333333-3333-4333-8333-333333333333';
const PAY_GROUP = '66666666-6666-4666-8666-666666666661';
const OTHER_PAY_GROUP = '66666666-6666-4666-8666-666666666662';
const LEGAL_ENTITY = '12121212-1212-4121-8121-121212121212';
const CANCELLED_RUN = '99999999-0000-4000-8000-000000000001';
const CREATED = '77777777-0000-4000-8000-000000000001';
const BASIC = '77777777-0000-4000-8000-000000000002';
const OTHER_COMPONENT = '77777777-0000-4000-8000-000000000003';
const ME = { company_id: COMPANY, user_id: KISHORE };

const FY = { component_id: CREATED, pay_group_ids: PAY_GROUP, financial_year: '2025-2026' };
const DEC = {
  component_id: CREATED,
  pay_group_ids: PAY_GROUP,
  year: '2025',
  month: PayrollMonth.DEC,
};
const page = (extra: Partial<ComponentClaimReportRequestDTO> = {}) =>
  ({ page: 1, limit: 50, ...extra }) as ComponentClaimReportRequestDTO;

describe.skipIf(process.env.REPORTING_POSTGRES_TESTS !== '1')(
  'component claim reports on PostgreSQL',
  () => {
    let setup: DataSource;
    let db: DataSource;
    let reports: ComponentClaimReportService;
    let exports: ReportExportService;
    const notifications = { sendPushNotification: vi.fn().mockResolvedValue({ status: 'sent' }) };
    const schema = `component_claim_reports_test_${process.pid}`;

    const insert = async (table: string, row: Record<string, unknown>) => {
      const keys = Object.keys(row);
      await db.query(
        `INSERT INTO "${schema}"."${table}" (${keys.map((k) => `"${k}"`).join(', ')})
       VALUES (${keys.map((_, i) => `$${i + 1}`).join(', ')})`,
        Object.values(row).map((value) =>
          value && typeof value === 'object' && !(value instanceof Date)
            ? JSON.stringify(value)
            : value,
        ),
      );
    };

    /** A calculation of a 2025/2026 month with the given component lines. */
    const calc = async (input: {
      employee: string;
      company?: string;
      payGroup?: string;
      year: number;
      month: number;
      status?: string;
      run?: string;
      createdAt?: string;
      lines: [string, number | string][];
    }) => {
      const mm = String(input.month).padStart(2, '0');
      await insert('payroll_employee_calculations', {
        organization_id: input.company ?? COMPANY,
        employee_id: input.employee,
        pay_group_id: input.payGroup ?? PAY_GROUP,
        calculation_run_id: `CALC-${input.employee.slice(0, 4)}-${input.year}-${input.month}`,
        payroll_run_id: input.run ?? null,
        run_start_date: `${input.year}-${mm}-01`,
        run_end_date: new Date(Date.UTC(input.year, input.month, 0)).toISOString().slice(0, 10),
        payroll_month: input.month,
        payroll_year: input.year,
        payroll_type: 'NORMAL',
        status: input.status ?? 'FINALIZED',
        gross_earnings: 50000,
        total_deductions: 0,
        net_pay: 50000,
        employer_contributions: 0,
        component_breakup: input.lines.map(([code, amount]) => ({
          component_code: code,
          component_name: code,
          amount,
          prorated_amount: amount,
          section_name: 'EARNINGS',
        })),
        calculation_json: {},
        ...(input.createdAt ? { created_at: input.createdAt } : {}),
      });
    };

    let claimNumber = 0;
    const claim = async (input: {
      employee: string;
      company?: string;
      component?: string;
      payGroup?: string | null;
      month: string;
      amount: number;
      approved?: number;
      status: string;
      deleted?: boolean;
    }) =>
      insert('payroll_salary_component_claim', {
        salary_component_claim_code: `SCC-${++claimNumber}`,
        organization_id: input.company ?? COMPANY,
        employee_id: input.employee,
        payroll_salary_component_id: input.component ?? CREATED,
        payroll_pay_group_id: input.payGroup === undefined ? PAY_GROUP : input.payGroup,
        claim_amount: input.amount,
        approved_amount: input.approved ?? null,
        status: input.status,
        claim_date: `${input.month}-15`,
        run_start_date: `${input.month}-01`,
        ...(input.deleted ? { deleted_at: new Date('2025-12-20T00:00:00Z') } : {}),
      });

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
        name: 'First unit',
        company_id: COMPANY,
        legal_entity_id: LEGAL_ENTITY,
      });
      await insert('departments', { id: 5, name: 'QA', company_id: COMPANY, business_unit_id: 1 });
      await insert('designations', { id: 3, name: 'QA Engineer', company_id: COMPANY, level: 1 });
      for (const [payroll_pay_group_id, organization_id, pay_group_name] of [
        [PAY_GROUP, COMPANY, 'GG suppliers'],
        [OTHER_PAY_GROUP, OTHER_COMPANY, 'Other Group'],
      ])
        await insert('payroll_pay_group', {
          payroll_pay_group_id,
          organization_id,
          pay_group_code: pay_group_name.toUpperCase().replace(' ', '_'),
          legal_entity_id: LEGAL_ENTITY,
          legal_entity_name: 'Keka',
          country_code: 'IN',
          currency_code: 'INR',
          currency_name: 'India Rupee',
          payroll_provider: 'KEKA',
          pay_group_name,
          pay_frequency: 'MONTHLY',
          status: 'active',
          setup_status: 'COMPLETED',
        });
      for (const [id, organization_id, code, name, claimable] of [
        [CREATED, COMPANY, 'CREATED_REIMBURSABLE', 'Created Reimbursable', true],
        [BASIC, COMPANY, 'BASIC', 'Basic', false],
        [OTHER_COMPONENT, OTHER_COMPANY, 'OTHER_REIMBURSABLE', 'Other Reimbursable', true],
      ] as const)
        await insert('payroll_salary_component', {
          payroll_salary_component_id: id,
          organization_id,
          component_code: code,
          component_name: name,
          component_frequency: 'MONTHLY',
          component_category: 'EARNING',
          component_type: 'ALLOWANCE',
          allow_employee_level_override: claimable,
        });

      const people = [
        [KISHORE, COMPANY, 'A1', 'Kishore', 'Kumar', PAY_GROUP],
        [RAJ, COMPANY, 'A2', 'Raj', 'Kapoor', PAY_GROUP],
        [MAHESH, COMPANY, 'A3', 'Mahesh', 'Kapoor', PAY_GROUP],
        [OTHER_EMPLOYEE, OTHER_COMPANY, 'A1', 'Other', 'Tenant', OTHER_PAY_GROUP],
      ] as const;
      for (const [user_id, company_id, emp_id, first_name, last_name, pay_group] of people) {
        const own = company_id === COMPANY;
        await insert('user', {
          user_id,
          company_id,
          emp_id,
          email: `${first_name}@test.local`,
          isActive: true,
        });
        await insert('user_info', { user_id, first_name, last_name });
        await insert('job_details', {
          user_id,
          department_id: own ? 5 : null,
          designation_id: own ? 3 : null,
          employment_type: 'PERMANENT',
          date_of_joining: '2025-01-01',
        });
        await insert('user_payroll', {
          user_id,
          company_id,
          annual_salary: 600000,
          payroll_pay_group_id: pay_group,
          remuneration_type: 'Annual',
          effective_from: '2025-01-01',
        });
      }
      await insert('user_verified_data', {
        user_id: KISHORE,
        verification_type: 'PAN_CARD',
        verificationID: 'ABCDE1234F',
      });
      await insert('payroll_run', {
        payroll_run_id: CANCELLED_RUN,
        payroll_run_code: 'PAY_RUN_CANCELLED',
        company_id: COMPANY,
        pay_group_id: PAY_GROUP,
        legal_entity_id: LEGAL_ENTITY,
        run_start_date: '2025-12-01',
        run_end_date: '2025-12-31',
        run_type: 'OFF_CYCLE',
        status: 'CANCELLED',
      });

      // Kishore accrues 1000 a month (Nov, Dec; Dec recalculated from 900).
      await calc({
        employee: KISHORE,
        year: 2025,
        month: 11,
        lines: [
          ['CREATED_REIMBURSABLE', 1000],
          ['BASIC', 30000],
        ],
      });
      await calc({
        employee: KISHORE,
        year: 2025,
        month: 12,
        createdAt: '2025-12-28T00:00:00Z',
        lines: [['CREATED_REIMBURSABLE', 900]],
      });
      await calc({
        employee: KISHORE,
        year: 2025,
        month: 12,
        createdAt: '2025-12-30T00:00:00Z',
        lines: [['created_reimbursable ', '1000']],
      });
      // Not counted: a draft, a cancelled run and the next financial year.
      await calc({
        employee: KISHORE,
        year: 2025,
        month: 10,
        status: 'CALCULATED',
        lines: [['CREATED_REIMBURSABLE', 5000]],
      });
      await calc({
        employee: KISHORE,
        year: 2025,
        month: 12,
        run: CANCELLED_RUN,
        lines: [['CREATED_REIMBURSABLE', 7000]],
      });
      await calc({
        employee: KISHORE,
        year: 2026,
        month: 4,
        lines: [['CREATED_REIMBURSABLE', 1000]],
      });
      // Another company with the same employee number.
      await calc({
        employee: OTHER_EMPLOYEE,
        company: OTHER_COMPANY,
        payGroup: OTHER_PAY_GROUP,
        year: 2025,
        month: 12,
        lines: [['CREATED_REIMBURSABLE', 4444]],
      });

      await claim({
        employee: KISHORE,
        month: '2025-11',
        amount: 600,
        approved: 500,
        status: 'APPROVED',
      });
      await claim({ employee: KISHORE, month: '2025-12', amount: 200, status: 'PENDING' });
      await claim({ employee: KISHORE, month: '2025-12', amount: 150, status: 'REJECTED' });
      await claim({
        employee: KISHORE,
        month: '2025-12',
        amount: 999,
        status: 'PENDING',
        deleted: true,
      });
      await claim({
        employee: RAJ,
        month: '2025-12',
        amount: 300,
        status: 'PENDING',
        payGroup: null,
      });
      await claim({
        employee: MAHESH,
        month: '2025-12',
        amount: 100,
        approved: 100,
        status: 'PAID',
      });
      await claim({
        employee: OTHER_EMPLOYEE,
        company: OTHER_COMPANY,
        component: OTHER_COMPONENT,
        payGroup: OTHER_PAY_GROUP,
        month: '2025-12',
        amount: 50,
        status: 'PENDING',
      });

      reports = new ComponentClaimReportService(db);
      const entityMap = {
        ReportExportJobEntity,
        ReportSavedViewEntity,
        ReportScheduleEntity,
        ReportScheduleRunEntity,
        UserEntity,
      };
      const databaseService = Object.assign(Object.create(DatabaseService.prototype), {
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
      if (db?.isInitialized) await db.destroy();
      if (setup?.isInitialized) {
        await setup.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);
        await setup.destroy();
      }
    });

    it('annual statement: finalized accruals, claims and payments of the financial year', async () => {
      const result = await reports.run(T.ANNUAL, COMPANY, page(FY));
      expect(result.title).toBe('Annual Created Reimbursable Claim Report');
      expect(result.list).toEqual([
        expect.objectContaining({
          employee_number: 'A1',
          employee_name: 'Kishore Kumar',
          pay_group: 'GG suppliers',
          employment_status: 'Working',
          worker_type: 'Permanent',
          job_title: 'QA Engineer',
          department: 'QA',
          sub_department: 'Not Available',
          pan_number: 'ABCDE1234F',
          total_accrued: 2000,
          claimed_amount: 800,
          paid_amount: 500,
          paid_as_taxable_amount: 0,
          voided_amount: 0,
          remaining_balance: 1500,
        }),
        expect.objectContaining({
          employee_number: 'A2',
          total_accrued: 0,
          claimed_amount: 300,
          paid_amount: 0,
          remaining_balance: 0,
        }),
        expect.objectContaining({ employee_number: 'A3', claimed_amount: 100, paid_amount: 100 }),
      ]);
      const next = await reports.run(
        T.ANNUAL,
        COMPANY,
        page({ ...FY, financial_year: '2026-2027' }),
      );
      expect(next.list).toEqual([
        expect.objectContaining({
          employee_number: 'A1',
          total_accrued: 1000,
          remaining_balance: 1000,
        }),
      ]);
    });

    it('monthly: accumulated, paid, unclaimed balance carried forward and pending claims', async () => {
      const result = await reports.run(T.MONTHLY, COMPANY, page(DEC));
      expect(result.title).toBe('Created Reimbursable');
      expect(result.total).toBe(3);
      expect(result.list[0]).toMatchObject({
        employee_number: 'A1',
        regular_accumulated_amount_for_month: 1000,
        arrear_accumulated_amount_for_month: 0,
        total_accumulated_amount_for_month: 1000,
        paid_amount_for_month: 0,
        // Nov + Dec accrued (2000) - claimed (600 + 200; rejected and deleted ignored)
        total_unclaimed_amount: 1200,
        unclaimed_amount_action: 'Carry Forward',
        pending_claim_amount_in_month: 200,
      });
      expect(result.list[1]).toMatchObject({
        employee_number: 'A2',
        pay_group: 'GG suppliers',
        total_unclaimed_amount: -300,
        pending_claim_amount_in_month: 300,
      });
      expect(result.list[2]).toMatchObject({ employee_number: 'A3', paid_amount_for_month: 100 });

      const filtered = await reports.run(
        T.MONTHLY,
        COMPANY,
        page({ ...DEC, search: 'kish', column_filters: { department: 'qa' }, limit: 1 }),
      );
      expect(filtered).toMatchObject({ total: 1, list: [{ employee_number: 'A1' }] });
      const nov = await reports.run(T.MONTHLY, COMPANY, page({ ...DEC, month: PayrollMonth.NOV }));
      expect(nov.list).toEqual([
        expect.objectContaining({
          employee_number: 'A1',
          regular_accumulated_amount_for_month: 1000,
          paid_amount_for_month: 500,
          total_unclaimed_amount: 400,
        }),
      ]);
    });

    it('only the company’s reimbursable components; other companies stay out', async () => {
      const options = await reports.filterOptions(COMPANY);
      expect(options.components).toEqual([
        { id: CREATED, label: 'Created Reimbursable', code: 'CREATED_REIMBURSABLE', active: true },
      ]);
      expect(options.financialYears.map((fy) => fy.id)).toEqual(['2026-2027', '2025-2026']);
      const catalog = await reports.catalog(COMPANY, { page: 1, limit: 10, skip: 0 } as never);
      expect(catalog.list.map((item) => item.title)).toEqual([
        'Annual Created Reimbursable Claim Report',
        'Created Reimbursable',
      ]);
      await expect(
        reports.run(T.MONTHLY, COMPANY, page({ ...DEC, component_id: OTHER_COMPONENT })),
      ).rejects.toThrow('Reimbursable component not found');
      await expect(
        reports.run(T.MONTHLY, COMPANY, page({ ...DEC, component_id: BASIC })),
      ).rejects.toThrow('Reimbursable component not found');
    });

    it('downloads the annual statement as Excel named for the component', async () => {
      const job = await exports.start(
        ME,
        await reports.exportRequest(T.ANNUAL, ME, ReportExportFormat.XLSX, FY, [
          'employee_number',
          'total_accrued',
          'remaining_balance',
        ]),
      );
      expect(job).toMatchObject({ status: ReportExportJobStatus.COMPLETED, row_count: 3 });
      const file = await exports.download('COMPONENT_CLAIM', ME, job.report_export_job_id);
      expect(file.file_name).toMatch(/^annual-created-reimbursable-claim-report/);
      const workbook = new ExcelJS.Workbook();
      await workbook.xlsx.load(file.content as never);
      const sheet = workbook.worksheets[0];
      expect((sheet.getRow(1).values as unknown[]).filter(Boolean)).toEqual([
        'Employee Number',
        'Total Accrued',
        'Remaining Balance',
      ]);
      expect((sheet.getRow(2).values as unknown[]).filter((v) => v !== undefined)).toEqual([
        'A1',
        2000,
        1500,
      ]);
    });
  },
);
