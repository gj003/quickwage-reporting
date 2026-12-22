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
import { reportTimeZone, shiftDate, todayIn } from '../helpdesk/helpdesk-report.query';
import { PayrollReportType, type PayrollReportRequestDTO } from './dto/payroll-report.dto';
import { financialYearOf } from './payroll-report.query';
import { PayrollReportService } from './payroll-report.service';

// entity-mapping require()s TS entity files, which Vitest cannot; entities are
// imported below instead.
vi.mock('../../database/entity-mapping', () => ({ allEntities: [], entityMapping: {} }));

/**
 * Runs every payroll report's SQL against a real PostgreSQL schema built from
 * all entities. Opt-in:
 * REPORTING_POSTGRES_TESTS=1 REPORTING_TEST_DATABASE_URL=postgres://.../<name containing "test">
 */
const COMPANY = '22222222-2222-4222-8222-222222222222';
const OTHER_COMPANY = '44444444-4444-4444-8444-444444444444';
const KISHORE = '11111111-1111-4111-8111-111111111111';
const MAHESH = '55555555-5555-4555-8555-555555555555';
const OTHER_EMPLOYEE = '33333333-3333-4333-8333-333333333333';
const PAY_GROUP = '66666666-6666-4666-8666-666666666661';
const OTHER_PAY_GROUP = '66666666-6666-4666-8666-666666666662';
const LEGAL_ENTITY = '12121212-1212-4121-8121-121212121212';
const COMPONENTS = {
  basic: '77777777-0000-4000-8000-000000000001',
  hra: '77777777-0000-4000-8000-000000000002',
  pfEmployee: '77777777-0000-4000-8000-000000000003',
  pfEmployer: '77777777-0000-4000-8000-000000000004',
  earnedBonus: '77777777-0000-4000-8000-000000000005',
};
const REVISIONS = {
  first: '88888888-0000-4000-8000-000000000001',
  current: '88888888-0000-4000-8000-000000000002',
  future: '88888888-0000-4000-8000-000000000003',
  mahesh: '88888888-0000-4000-8000-000000000004',
  rejected: '88888888-0000-4000-8000-000000000005',
  other: '88888888-0000-4000-8000-000000000006',
};
const LOCATION = 12;
const ME = { company_id: COMPANY, user_id: KISHORE };

const page = (extra: Partial<PayrollReportRequestDTO> = {}) =>
  ({ page: 1, limit: 50, ...extra }) as PayrollReportRequestDTO;

describe.skipIf(process.env.REPORTING_POSTGRES_TESTS !== '1')(
  'payroll reports on PostgreSQL',
  () => {
    let setup: DataSource;
    let db: DataSource;
    let reports: PayrollReportService;
    let exports: ReportExportService;
    const notifications = { sendPushNotification: vi.fn().mockResolvedValue({ status: 'sent' }) };
    const schema = `payroll_reports_test_${process.pid}`;
    const today = todayIn(reportTimeZone());
    const day = (days: number) => shiftDate(today, { days });
    const fy = financialYearOf(today);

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

      // --- organisation -------------------------------------------------------------
      for (const id of [COMPANY, OTHER_COMPANY])
        await insert('companies', { id, company_code: `C-${id.slice(0, 4)}` });
      await insert('hrms_address', {
        id: LOCATION,
        title: 'TechNova Solutions',
        address_type: 'COMPANY',
        company_id: COMPANY,
      });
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
      await insert('cost_centers', {
        id: 4,
        cost_center_code: 'CC1',
        name: 'COST CENTRE ONE',
        company_id: COMPANY,
      });
      await insert('departments', {
        id: 5,
        name: 'Finance',
        company_id: COMPANY,
        business_unit_id: 1,
        cost_center_id: 4,
      });
      await insert('designations', {
        id: 3,
        name: 'Payroll Specialist',
        company_id: COMPANY,
        level: 1,
      });

      for (const [payroll_pay_group_id, organization_id, pay_group_name] of [
        [PAY_GROUP, COMPANY, 'Reports Group'],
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

      const components = [
        [COMPONENTS.basic, 'BASIC', 'Basic', 'EARNING', 'FIXED', 1, false],
        [COMPONENTS.hra, 'HRA', 'HRA', 'EARNING', 'ALLOWANCE', 2, false],
        [
          COMPONENTS.pfEmployee,
          'PF_EMPLOYEE',
          'PF Employee',
          'DEDUCTION',
          'CONTRIBUTION',
          3,
          false,
        ],
        [
          COMPONENTS.pfEmployer,
          'PF_EMPLOYER',
          'PF - Employer',
          'EARNING',
          'CONTRIBUTION',
          4,
          false,
        ],
        [COMPONENTS.earnedBonus, 'EARNED_BONUS', 'Earned bonus', 'BONUS', 'BONUS', 5, true],
      ] as const;
      for (const [id, code, name, category, type, sequence, outside] of components) {
        await insert('payroll_salary_component', {
          payroll_salary_component_id: id,
          organization_id: COMPANY,
          component_code: code,
          component_name: name,
          component_frequency: 'MONTHLY',
          component_category: category,
          component_type: type,
        });
        await insert('payroll_pay_group_component', {
          organization_id: COMPANY,
          payroll_pay_group_id: PAY_GROUP,
          payroll_salary_component_id: id,
          display_sequence: sequence,
          component_category: category,
          component_frequency: 'MONTHLY',
          calculation_type: 'FIXED',
          mark_outside_salary_structure: outside,
        });
      }

      // --- employees ----------------------------------------------------------------
      const people = [
        [KISHORE, COMPANY, '87881', 'Kishore', 'Kumar', true, PAY_GROUP, 'Annual', 1200000],
        [MAHESH, COMPANY, '87885', 'Mahesh', 'Kapoor', false, PAY_GROUP, 'Monthly', 50000], // relieved
        [
          OTHER_EMPLOYEE,
          OTHER_COMPANY,
          '87881',
          'Other',
          'Tenant',
          true,
          OTHER_PAY_GROUP,
          'Annual',
          1,
        ],
      ] as const;
      for (const [
        user_id,
        company_id,
        emp_id,
        first_name,
        last_name,
        isActive,
        pay_group,
        remuneration_type,
        annual_salary,
      ] of people) {
        await insert('user', {
          user_id,
          company_id,
          emp_id,
          email: `${first_name}@test.local`,
          isActive,
        });
        await insert('user_info', { user_id, first_name, last_name });
        await insert('job_details', {
          user_id,
          department_id: company_id === COMPANY ? 5 : null,
          business_unit_id: company_id === COMPANY ? 1 : null,
          designation_id: company_id === COMPANY ? 3 : null,
          work_location_id: company_id === COMPANY ? LOCATION : null,
          employment_type: 'PERMANENT',
          date_of_joining: '2026-01-01',
        });
        await insert('user_payroll', {
          user_id,
          company_id,
          annual_salary,
          payroll_pay_group_id: pay_group,
          remuneration_type,
          effective_from: '2026-01-01',
          pf_details_available: user_id === KISHORE,
          pf_number: user_id === KISHORE ? 'MH/BAN/123' : null,
          uan: user_id === KISHORE ? '100123456789' : null,
          pt_state: 'Maharashtra',
        });
      }

      // --- salary revisions -----------------------------------------------------------
      const breakup = {
        items: [
          { componentName: 'Basic', monthlyAmount: 50000 },
          { componentName: 'HRA', monthlyAmount: 20000 },
          { componentName: 'PF Employee', monthlyAmount: 1800 },
          { componentName: 'PF - Employer', monthlyAmount: 1800 },
          { componentName: 'Earned bonus', annualAmount: 24000 },
        ],
      };
      const revisions = [
        [REVISIONS.first, KISHORE, COMPANY, day(-400), 1000000, 0, 'APPROVED', null],
        [REVISIONS.current, KISHORE, COMPANY, day(-10), 1200000, 100000, 'APPROVED', breakup],
        [REVISIONS.future, KISHORE, COMPANY, day(30), 1500000, 0, 'APPROVED', null],
        [REVISIONS.mahesh, MAHESH, COMPANY, day(-100), 600000, null, 'PENDING', null],
        [REVISIONS.rejected, MAHESH, COMPANY, day(-5), 900000, null, 'REJECTED', null],
        [REVISIONS.other, OTHER_EMPLOYEE, OTHER_COMPANY, day(-10), 1, null, 'APPROVED', null],
      ] as const;
      for (const [
        id,
        user_id,
        company_id,
        effective_from,
        regular_salary,
        bonus_amount,
        approval_status,
        salary_breakup,
      ] of revisions)
        await insert('employee_salary_revision', {
          employee_salary_revision_id: id,
          user_id,
          company_id,
          payroll_pay_group_id: company_id === COMPANY ? PAY_GROUP : OTHER_PAY_GROUP,
          effective_from,
          regular_salary,
          bonus_amount,
          approval_status,
          salary_breakup,
          remuneration_type: user_id === MAHESH ? 'Monthly' : 'Annual',
          created_by: KISHORE,
        });

      // --- bonuses, perks -------------------------------------------------------------
      const bonuses = [
        [KISHORE, COMPANY, 'Performance Bonus', 50000, day(-5), 'PAID', day(-3)],
        [KISHORE, COMPANY, 'Joining Bonus', 20000, day(10), 'PENDING', null],
        [KISHORE, COMPANY, 'Joining Bonus', 99999, day(-6), 'CANCELLED', null],
        [OTHER_EMPLOYEE, OTHER_COMPANY, 'Performance Bonus', 1, day(-5), 'PAID', day(-3)],
      ] as const;
      for (const [
        user_id,
        company_id,
        bonus_type,
        bonus_amount,
        payout_due_on,
        payment_status,
        paid_on,
      ] of bonuses)
        await insert('employee_bonus', {
          user_id,
          company_id,
          bonus_type,
          bonus_amount,
          payout_due_on,
          payment_status,
          paid_on,
          note: 'Q3',
        });
      await insert('employee_perk', {
        user_id: KISHORE,
        company_id: COMPANY,
        perk_type: 'Car Lease',
        amount: 120000,
        effective_from: day(-20),
      });

      // --- bank and identity ----------------------------------------------------------
      await insert('bank-details', {
        user_id: KISHORE,
        company_id: COMPANY,
        payment_mode: 'bank_transfer',
        account_number: '2956001234567890',
        ifsc_code: 'PUNB0295800',
        bank_name: 'Punjab National Bank',
        name_on_account: 'Kishore Kumar',
      });
      await insert('user_verified_data', {
        user_id: KISHORE,
        verification_type: 'PAN_CARD',
        verificationID: 'ABCDE1234F',
        verifiedData: { name: 'KISHORE KUMAR', dob: '12-04-1995' },
      });
      await insert('user_verified_data', {
        user_id: KISHORE,
        verification_type: 'AADHAAR_CARD',
        verificationID: '1234 5678 9012',
        verifiedData: {
          name: 'Kishore Kumar',
          gender: 'M',
          address: { city: 'Pune', state: 'Maharashtra' },
        },
      });

      reports = new PayrollReportService(db);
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

    it('Current CTC: current revision, this year’s bonuses by type, perks and components; own company only', async () => {
      const result = await reports.run(PayrollReportType.CURRENT_CTC, COMPANY, page());
      expect(result.list.map((r) => r.employee_number)).toEqual(['87881', '87885']);
      expect(result.list[0]).toMatchObject({
        employee_name: 'Kishore Kumar',
        employee_user_id: KISHORE,
        date_of_joining: '2026-01-01',
        pay_group: 'Reports Group',
        remuneration_type: 'Annual',
        employment_status: 'Working',
        worker_type: 'Permanent',
        job_title: 'Payroll Specialist',
        department: 'Finance',
        sub_department: 'Not Available',
        location: 'TechNova Solutions',
        business_unit: 'First unit',
        cost_center: 'COST CENTRE ONE',
        revision_effective_from: day(-10),
        total_bonus: 70000, // cancelled bonus excluded
        bonus_performance_bonus: 50000,
        bonus_joining_bonus: 20000,
        total_perk: 120000,
        regular_salary: 1200000,
        total_ctc: 1200000 + 70000 + 120000,
        comp_basic: 600000,
        comp_hra: 240000,
        comp_earned_bonus: 24000,
        total: 864000,
        comp_pf_employee: 21600,
        comp_pf_employer: 21600,
      });
      // A pending revision counts (as in HRMS); the newer rejected one does not.
      expect(result.list[1]).toMatchObject({
        employment_status: 'Relieved',
        regular_salary: 600000,
        remuneration_type: 'Monthly',
        total: null,
      });

      const ids = async (extra: Partial<PayrollReportRequestDTO>) =>
        (await reports.run(PayrollReportType.CURRENT_CTC, COMPANY, page(extra))).list.map(
          (r) => r.employee_number,
        );
      expect(await ids({ remuneration_type: 'MONTHLY' })).toEqual(['87885']);
      expect(await ids({ employment_status: 'WORKING' })).toEqual(['87881']);
      expect(await ids({ currency: 'INR', pay_group_ids: PAY_GROUP })).toHaveLength(2);
      expect(await ids({ pay_group_ids: OTHER_PAY_GROUP })).toEqual([]);
      expect(
        await ids({ cost_center_ids: '4', department_ids: '5', location_ids: String(LOCATION) }),
      ).toHaveLength(2);
      expect(await ids({ job_title_ids: '99' })).toEqual([]);
      expect(await ids({ search: 'kapoor' })).toEqual(['87885']);
      expect(await ids({ column_filters: { employment_status: 'reliev' } })).toEqual(['87885']);
      expect(await ids({ column_filters: { date_of_joining: 'Jan 2026' } })).toHaveLength(2);
    });

    it('Current Regular Salary and Current Salary Structure (monthly, net pay)', async () => {
      const regular = await reports.run(PayrollReportType.CURRENT_REGULAR_SALARY, COMPANY, page());
      expect(regular.list[0]).toMatchObject({ salary: 1200000, structure_name: 'Not Available' });

      const structure = await reports.run(
        PayrollReportType.CURRENT_SALARY_STRUCTURE,
        COMPANY,
        page({
          pay_group_ids: PAY_GROUP,
          remuneration_type: 'ANNUAL',
          frequency: 'MONTHLY' as never,
          columns: 'employee_number,frequency,annual,comp_basic,total,comp_pf_employee,net_pay',
        }),
      );
      expect(structure.list).toEqual([
        {
          employee_number: '87881',
          frequency: 'Monthly',
          annual: 100000,
          comp_basic: 50000,
          total: 72000,
          comp_pf_employee: 1800,
          net_pay: 70200,
        },
      ]);
    });

    it('Paygroup Configuration Based CTC splits Part of CTC and Outside CTC per pay group', async () => {
      const result = await reports.run(
        PayrollReportType.PAYGROUP_CONFIGURATION_BASED_CTC,
        COMPANY,
        page({ search: '87881' }),
      );
      expect(result.list[0]).not.toHaveProperty('pay_group');
      expect(result.list[0]).toMatchObject({
        comp_basic: 600000,
        inside_total_a: 600000 + 240000 + 21600,
        comp_earned_bonus: 24000,
        outside_total_b: 24000,
        total_a_b: 885600,
      });
    });

    it('Salary Revision and Employee CTC: revisions effective in the range, with change and version', async () => {
      const revision = await reports.run(
        PayrollReportType.SALARY_REVISION_REPORT,
        COMPANY,
        page({ pay_group_ids: PAY_GROUP, from_date: day(-30), to_date: today }),
      );
      expect(revision.list).toEqual([
        expect.objectContaining({
          employee_number: '87881',
          previous_ctc: 1000000,
          revised_ctc: 1300000,
          percentage_change_in_ctc: 30,
          amount_change_in_ctc: 300000,
          previous_regular_salary: 1000000,
          revised_regular_salary: 1200000,
          percentage_change_in_regular_salary: 20,
          amount_change_in_regular_salary: 200000,
          effective_from: day(-10),
          revised_on_utc: expect.stringMatching(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/),
          revised_by: 'Kishore Kumar',
        }),
      ]);

      const ctc = await reports.run(
        PayrollReportType.EMPLOYEE_CTC_REPORT,
        COMPANY,
        page({
          pay_group_ids: PAY_GROUP,
          from_date: day(-500),
          to_date: today,
          remuneration_type: 'ANNUAL,MONTHLY',
        }),
      );
      expect(ctc.list.map((r) => [r.employee_number, r.version, r.ctc])).toEqual([
        ['87881', 2, 1300000],
        ['87881', 1, 1000000],
        ['87885', 1, 600000],
      ]);
      expect(ctc.list[0]).toMatchObject({ total_outside_components: 24000, comp_basic: 600000 });
    });

    it('Bonus Status: bonuses due in the range (presets end yesterday), paid amount and status', async () => {
      const result = await reports.run(
        PayrollReportType.BONUS_STATUS_REPORT,
        COMPANY,
        page({ country: 'IN', pay_group_ids: PAY_GROUP, date_preset: 'LAST_30_DAYS' as never }),
      );
      expect(result.list.map((r) => [r.bonus_type, r.status])).toEqual([
        ['Performance Bonus', 'Paid'],
        ['Joining Bonus', 'Cancelled'],
      ]);
      expect(result.list[0]).toMatchObject({
        payroll_type: 'Not Available',
        payable_amount: 50000,
        paid_amount: 50000,
        payout_date: day(-5),
        paid_date: day(-3),
        note: 'Q3',
        remarks: 'Not Available',
      });
    });

    it('Perks, Financial Information and Employee Bank Details', async () => {
      const perks = await reports.run(
        PayrollReportType.PERKS_INFORMATION,
        COMPANY,
        page({ pay_group_ids: PAY_GROUP, financial_year: fy }),
      );
      expect(perks.list).toEqual([
        expect.objectContaining({ perquisite: 'Car Lease', amount: 120000, taxable_amount: null }),
      ]);

      const financial = await reports.run(PayrollReportType.FINANCIAL_INFORMATION, COMPANY, page());
      expect(financial.list[0]).toMatchObject({
        payment_mode: 'Bank Transfer',
        bank_name: 'Punjab National Bank',
        account_number: '2956001234567890',
        ifsc_code: 'PUNB0295800',
        pan_number: 'ABCDE1234F',
        name_on_pan_card: 'KISHORE KUMAR',
        date_of_birth_on_pan: '12-04-1995',
        aadhaar_card_number: 'XXXX XXXX 9012',
        address_on_aadhaar: 'Pune, Maharashtra',
        gender_on_aadhaar: 'M',
        pf_details_available: 'Yes',
        pf_number: 'MH/BAN/123',
        uan: '100123456789',
        esi_eligible: 'No',
        pt_state: 'Maharashtra',
      });
      expect(financial.list[1]).toMatchObject({
        bank_name: 'Not Available',
        pan_number: 'Not Available',
      });

      const bank = await reports.run(
        PayrollReportType.EMPLOYEE_BANK_DETAILS_REPORT,
        COMPANY,
        page(),
      );
      expect(bank.list).toEqual([
        {
          employee_number: '87881',
          full_name: 'Kishore Kumar',
          employee_user_id: KISHORE,
          salary_payment_mode: 'Bank Transfer',
          bank_name: 'Punjab National Bank',
          account_number: '2956001234567890',
          name_on_the_account: 'Kishore Kumar',
          ifsc_code: 'PUNB0295800',
        },
      ]);
    });

    it('company columns and filter options come from the company’s own data', async () => {
      const columns = await reports.companyColumns(PayrollReportType.CURRENT_CTC, ME);
      const keys = columns.map((c) => c.key);
      expect(keys.slice(keys.indexOf('total_bonus'))).toEqual([
        'total_bonus',
        'bonus_joining_bonus',
        'bonus_performance_bonus',
        'total_perk',
        'regular_salary',
        'comp_basic',
        'comp_hra',
        'comp_earned_bonus',
        'total',
        'comp_pf_employee',
        'comp_pf_employer',
      ]);
      const options = await reports.filterOptions(COMPANY);
      expect(options.payGroups).toEqual([
        { id: PAY_GROUP, label: 'Reports Group', country: 'IN', currency: 'INR' },
      ]);
      expect(options.costCenters).toEqual([{ id: '4', label: 'COST CENTRE ONE' }]);
      expect(options.jobTitles).toEqual([{ id: '3', label: 'Payroll Specialist' }]);
      expect(options.financialYears.map((y) => y.id)).toContain(fy);
    });

    it('downloads Current CTC as Excel with the chosen columns, component headers included', async () => {
      const job = await exports.start(
        ME,
        await reports.exportRequest(
          PayrollReportType.CURRENT_CTC,
          ME,
          ReportExportFormat.XLSX,
          {},
          [
            'employee_number',
            'employee_name',
            'revision_effective_from',
            'comp_basic',
            'total_ctc',
          ],
        ),
      );
      expect(job).toMatchObject({ status: ReportExportJobStatus.COMPLETED, row_count: 2 });
      const file = await exports.download('PAYROLL', ME, job.report_export_job_id);
      const workbook = new ExcelJS.Workbook();
      await workbook.xlsx.load(file.content as never);
      const sheet = workbook.worksheets[0];
      expect((sheet.getRow(1).values as unknown[]).filter(Boolean)).toEqual([
        'Employee Number',
        'Employee Name',
        'Revision Effective From',
        'Basic',
        'Total CTC',
      ]);
      expect(sheet.rowCount).toBe(3);
    });
  },
);
