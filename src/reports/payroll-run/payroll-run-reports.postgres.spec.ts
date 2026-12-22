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
import {
  PayrollMonth,
  PayrollRunReportType as T,
  type PayrollRunReportRequestDTO,
} from './dto/payroll-run-report.dto';
import { PayrollRunReportService } from './payroll-run-report.service';
import { PayrollYtdReportType as Y } from '../payroll-ytd/dto/payroll-ytd-report.dto';
import { PayrollYtdReportService } from '../payroll-ytd/payroll-ytd-report.service';
import {
  IncomeTaxReportType as IT,
  PayrollAuditReportType,
} from '../income-tax/dto/income-tax-report.dto';
import {
  IncomeTaxReportService,
  PayrollAuditReportService,
} from '../income-tax/income-tax-report.service';

import { PfStatutoryReportType as PF } from '../pf-statutory/dto/pf-statutory-report.dto';
import { PfStatutoryReportService } from '../pf-statutory/pf-statutory-report.service';
import { EsiStatutoryReportType as ESI } from '../esi-statutory/dto/esi-statutory-report.dto';
import { EsiStatutoryReportService } from '../esi-statutory/esi-statutory-report.service';
import {
  LwfReportType,
  ProfessionalTaxReportType as PT,
} from '../professional-tax/dto/professional-tax-report.dto';
import {
  LwfReportService,
  ProfessionalTaxReportService,
} from '../professional-tax/professional-tax-report.service';
import { GccStatutoryReportType as GCC } from '../gcc-statutory/dto/gcc-statutory-report.dto';
import { GccStatutoryReportService } from '../gcc-statutory/gcc-statutory-report.service';
import { LoanReportType as LOAN } from '../loan/dto/loan-report.dto';
import { LoanReportService } from '../loan/loan-report.service';
import { FullFinalSettlementReportType as FNF } from '../full-final-settlement/dto/full-final-settlement-report.dto';
import { FullFinalSettlementReportService } from '../full-final-settlement/full-final-settlement-report.service';

const AUDIT = PayrollAuditReportType.EMPLOYEE_FINANCE_AUDIT;

// entity-mapping require()s TS entity files, which Vitest cannot; entities are
// imported below instead.
vi.mock('../../database/entity-mapping', () => ({ allEntities: [], entityMapping: {} }));

/**
 * Runs every payroll run report's SQL against a real PostgreSQL schema built
 * from all entities. Opt-in:
 * REPORTING_POSTGRES_TESTS=1 REPORTING_TEST_DATABASE_URL=postgres://.../<name containing "test">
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
const APRIL_RUN = '99999999-0000-4000-8000-000000000001';
const BATCH = '99999999-0000-4000-8000-000000000002';
const INPUTS = {
  payment: '99999999-0000-4000-8000-000000000011',
  deduction: '99999999-0000-4000-8000-000000000012',
  reversal: '99999999-0000-4000-8000-000000000013',
  overtime: '99999999-0000-4000-8000-000000000014',
  shift: '99999999-0000-4000-8000-000000000015',
};
const COMPONENTS = {
  basic: '77777777-0000-4000-8000-000000000001',
  hra: '77777777-0000-4000-8000-000000000002',
  pfEmployee: '77777777-0000-4000-8000-000000000003',
};
const LOCATION = 12;
const ME = { company_id: COMPANY, user_id: KISHORE };

const april = { pay_group_ids: PAY_GROUP, year: '2026', month: PayrollMonth.APR };
const compare = {
  pay_group_ids: PAY_GROUP,
  year_one: '2026',
  month_one: PayrollMonth.MAR,
  year_two: '2026',
  month_two: PayrollMonth.APR,
};
const page = (extra: Partial<PayrollRunReportRequestDTO> = {}) =>
  ({ page: 1, limit: 50, ...extra }) as PayrollRunReportRequestDTO;

/** A finalized calculation; amounts follow HRMS's persisted shape. */
function calc(input: {
  employee: string;
  company?: string;
  payGroup?: string;
  month: number;
  type?: 'NORMAL' | 'FNF';
  status?: string;
  run?: string;
  createdAt?: string;
  gross: number;
  deductions: number;
  net: number;
  employer: number;
  lines: [string, string, number, string?][];
  json?: Record<string, unknown>;
}) {
  const end = new Date(Date.UTC(2026, input.month, 0)).toISOString().slice(0, 10);
  return {
    organization_id: input.company ?? COMPANY,
    employee_id: input.employee,
    pay_group_id: input.payGroup ?? PAY_GROUP,
    calculation_run_id: `CALC-${input.employee.slice(0, 4)}-${input.month}`,
    payroll_run_id: input.run ?? null,
    run_start_date: `2026-${String(input.month).padStart(2, '0')}-01`,
    run_end_date: end,
    payroll_month: input.month,
    payroll_year: 2026,
    payroll_type: input.type ?? 'NORMAL',
    status: input.status ?? 'FINALIZED',
    gross_earnings: input.gross,
    total_deductions: input.deductions,
    net_pay: input.net,
    employer_contributions: input.employer,
    component_breakup: input.lines.map(([code, name, amount, section]) => ({
      component_code: code,
      component_name: name,
      amount,
      prorated_amount: amount,
      calculation_type: 'FIXED',
      is_taxable: true,
      section_name: section ?? 'EARNINGS',
    })),
    calculation_json: input.json ?? {},
    ...(input.createdAt ? { created_at: input.createdAt } : {}),
  };
}

const stat = (tax: number, pf: number, pt: number) => ({
  tax,
  statutory: pf + pt,
  employerContributions: pf,
  effective: {
    pf,
    pfEmployer: pf,
    pt,
    esiEmployee: 0,
    esiEmployer: 0,
    lwfEmployee: 0,
    lwfEmployer: 0,
  },
});

describe.skipIf(process.env.REPORTING_POSTGRES_TESTS !== '1')(
  'payroll run reports on PostgreSQL',
  () => {
    let setup: DataSource;
    let db: DataSource;
    let reports: PayrollRunReportService;
    let exports: ReportExportService;
    const notifications = { sendPushNotification: vi.fn().mockResolvedValue({ status: 'sent' }) };
    const schema = `payroll_run_reports_test_${process.pid}`;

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
        title: 'Delhi location',
        state: 'Delhi',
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
        name: 'QE',
        company_id: COMPANY,
        business_unit_id: 1,
        cost_center_id: 4,
      });
      await insert('designations', { id: 3, name: 'QA Engineer', company_id: COMPANY, level: 1 });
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
        [COMPONENTS.basic, 'BASIC', 'Basic', 'EARNING', 'FIXED', 1],
        [COMPONENTS.hra, 'HRA', 'HRA', 'EARNING', 'ALLOWANCE', 2],
        [COMPONENTS.pfEmployee, 'PF_EMPLOYEE', 'PF Employee', 'DEDUCTION', 'CONTRIBUTION', 3],
      ] as const;
      for (const [id, code, name, category, type, sequence] of components) {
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
        });
      }
      for (const [component, code] of [
        [COMPONENTS.basic, '4001'],
        [COMPONENTS.pfEmployee, '2001'],
      ])
        await insert('payroll_salary_component_accounting_code', {
          organization_id: COMPANY,
          payroll_salary_component_id: component,
          transaction_type: 'DEBIT',
          accounting_code: code,
        });

      // --- employees ----------------------------------------------------------------
      const people = [
        [KISHORE, COMPANY, '87881', 'Kishore', 'Kumar', '2026-01-01', PAY_GROUP],
        [RAJ, COMPANY, '87883', 'Raj', 'Kapoor', '2026-04-10', PAY_GROUP],
        [MAHESH, COMPANY, '87885', 'Mahesh', 'Kapoor', '2026-01-01', PAY_GROUP],
        [OTHER_EMPLOYEE, OTHER_COMPANY, '87881', 'Other', 'Tenant', '2026-01-01', OTHER_PAY_GROUP],
      ] as const;
      for (const [
        user_id,
        company_id,
        emp_id,
        first_name,
        last_name,
        joined,
        pay_group,
      ] of people) {
        const own = company_id === COMPANY;
        await insert('user', {
          user_id,
          company_id,
          emp_id,
          email: `${first_name}@test.local`,
          isActive: true,
        });
        await insert('user_info', {
          user_id,
          first_name,
          last_name,
          gender: 'M',
          dob: user_id === KISHORE ? '1994-05-12' : 'not a date',
        });
        await insert('job_details', {
          user_id,
          department_id: own ? 5 : null,
          business_unit_id: own ? 1 : null,
          designation_id: own ? 3 : null,
          work_location_id: own ? LOCATION : null,
          employment_type: 'PERMANENT',
          employment_time_type: 'FULL_TIME',
          date_of_joining: joined,
        });
        await insert('user_payroll', {
          user_id,
          company_id,
          annual_salary: 840000,
          payroll_pay_group_id: pay_group,
          remuneration_type: 'Annual',
          effective_from: joined,
          uan: user_id === KISHORE ? '100123456789' : null,
          pf_number: user_id === KISHORE ? 'DL/CPM/123' : null,
          esi_number: user_id === KISHORE ? '3100123456' : null,
        });
      }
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
        verifiedData: {},
      });
      await insert('employee_exit_request', {
        display_code: 'EXITREQ-1',
        employee_id: MAHESH,
        last_working_day: '2026-04-15',
        status: 'EXITED',
        initiation_reason: 'EMPLOYEE_RESIGNATION',
      });

      // --- payroll ------------------------------------------------------------------
      await insert('payroll_run', {
        payroll_run_id: APRIL_RUN,
        payroll_run_code: 'PAY_RUN_APR',
        company_id: COMPANY,
        pay_group_id: PAY_GROUP,
        legal_entity_id: LEGAL_ENTITY,
        run_start_date: '2026-04-01',
        run_end_date: '2026-04-30',
        run_type: 'REGULAR',
        status: 'COMPLETED',
      });
      const kishoreJson = (extra: Record<string, unknown>) => ({
        input: { employee: { annual_ctc: 840000 } },
        ...extra,
      });
      const calcs = [
        calc({
          employee: KISHORE,
          month: 3,
          gross: 70000,
          deductions: 6000,
          net: 64000,
          employer: 1800,
          lines: [
            ['BASIC', 'Basic', 50000],
            ['HRA', 'HRA', 20000],
          ],
          json: kishoreJson({
            taxAndStat: stat(4000, 1800, 200),
            attendance: { payable_days: 31, lop_days: 0, lop_reversal_days: 0 },
          }),
        }),
        // Superseded by the newer finalized April calculation below.
        calc({
          employee: KISHORE,
          month: 4,
          run: APRIL_RUN,
          createdAt: '2026-04-28T00:00:00Z',
          gross: 1,
          deductions: 0,
          net: 1,
          employer: 0,
          lines: [['BASIC', 'Basic', 1]],
        }),
        calc({
          employee: KISHORE,
          month: 4,
          run: APRIL_RUN,
          createdAt: '2026-04-30T00:00:00Z',
          gross: 76200,
          deductions: 7000,
          net: 82700,
          employer: 1800,
          lines: [
            ['BASIC', 'Basic', 50000],
            ['HRA', 'HRA', 20000],
            [`ADHOC_PAYMENT_${INPUTS.payment}`, 'Joining Bonus', 5000],
            [`ADHOC_DEDUCTION_${INPUTS.deduction}`, 'Canteen Recovery', 500, 'DEDUCTIONS'],
            [`LOP_REVERSAL_${INPUTS.reversal}`, 'LOP Reversal (Mar 2026)', 1200],
          ],
          json: kishoreJson({
            taxAndStat: stat(4500, 1800, 200),
            attendance: {
              payable_days: 29,
              lop_days: 1,
              lop_reversal_days: 1,
              overtime_hours: 6,
              overtime_amount: 1500,
            },
            bonus_payout: 10000,
            overtime_earning: 1500,
            expense_reimbursement: 2000,
          }),
        }),
        calc({
          employee: MAHESH,
          month: 3,
          gross: 30000,
          deductions: 2000,
          net: 28000,
          employer: 1800,
          lines: [['BASIC', 'Basic', 30000]],
          json: {
            taxAndStat: stat(0, 1800, 200),
            attendance: { payable_days: 31, lop_days: 0 },
          },
        }),
        calc({
          employee: MAHESH,
          month: 4,
          type: 'FNF',
          gross: 15000,
          deductions: 0,
          net: 73000,
          employer: 0,
          lines: [
            ['BASIC', 'Basic', 15000],
            ['FNF_GRATUITY', 'Gratuity', 50000],
            ['FNF_LEAVE_ENCASHMENT', 'Leave Encashment', 8000],
          ],
          json: {
            input: {
              fnf: {
                records: [
                  {
                    leave_encashment_amount: 8000,
                    leave_type_name: 'Paid Leave',
                    encashment_days: 10,
                  },
                  { gratuity_amount: 50000 },
                ],
              },
            },
          },
        }),
        calc({
          employee: RAJ,
          month: 4,
          status: 'ON_HOLD',
          gross: 0,
          deductions: 0,
          net: 0,
          employer: 0,
          lines: [],
          json: { reason: 'salary_processing_on_hold' },
        }),
        calc({
          employee: OTHER_EMPLOYEE,
          company: OTHER_COMPANY,
          payGroup: OTHER_PAY_GROUP,
          month: 4,
          gross: 999,
          deductions: 0,
          net: 999,
          employer: 0,
          lines: [['BASIC', 'Basic', 999]],
        }),
      ];
      for (const row of calcs) await insert('payroll_employee_calculations', row);

      const input = (id: string, section: string, amount: number, comment: string, extra = {}) =>
        insert('payroll_run_input', {
          payroll_run_input_id: id,
          payroll_run_input_code: `PAY_INPUT_${id.slice(-8)}`,
          organization_id: COMPANY,
          pay_group_id: PAY_GROUP,
          section,
          payroll_run_id: APRIL_RUN,
          employee_id: KISHORE,
          run_start_date: '2026-04-01',
          run_end_date: '2026-04-30',
          pay_period: 'MONTHLY',
          amount,
          comment,
          status: 'ACTIVE',
          ...extra,
        });
      await input(INPUTS.payment, 'ADHOC_PAYMENTS', 5000, 'Welcome bonus');
      await input(INPUTS.deduction, 'ADHOC_DEDUCTIONS', 500, 'Canteen March');
      await input(INPUTS.reversal, 'LOP_REVERSAL', 1, 'Reversal');
      await input(INPUTS.overtime, 'OVERTIME_ADJUSTMENT', 1500, 'Approved OT', {
        pay_action: 'PAY',
      });
      await input(INPUTS.shift, 'SHIFT_ALLOWANCE_ADJUSTMENT', 700, 'Night shifts');

      await insert('payroll_payment_batches', {
        payroll_payment_batch_id: BATCH,
        batch_code: 'BATCH-APR',
        company_id: COMPANY,
        pay_group_id: PAY_GROUP,
        run_start_date: '2026-04-01',
        run_end_date: '2026-04-30',
        payroll_run_id: APRIL_RUN,
        batch_name: 'April Bank Transfer',
        payment_mode: 'BANK_TRANSFER',
        status: 'PAID',
      });
      await insert('payroll_payment_batch_employees', {
        company_id: COMPANY,
        payroll_payment_batch_id: BATCH,
        employee_id: KISHORE,
        amount: 82700,
        bank_name: 'HDFC Bank',
        account_number: '50100012345678',
        ifsc_code: 'HDFC0001234',
        payment_mode: 'BANK_TRANSFER',
      });

      for (const [bonus_amount, payout_due_on, payment_status, paid_on] of [
        [25000, '2025-10-20', 'PAID', '2025-10-25'],
        [5000, '2026-02-01', 'PENDING', null],
        [99999, '2026-02-01', 'CANCELLED', null],
      ] as const)
        await insert('employee_bonus', {
          user_id: KISHORE,
          company_id: COMPANY,
          bonus_type: 'Diwali Bonus',
          bonus_amount,
          payout_due_on,
          payment_status,
          paid_on,
          payroll_pay_group_id: PAY_GROUP,
        });

      reports = new PayrollRunReportService(db);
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

    it('pay register: latest finalized calculation per run, gross to net, own company only', async () => {
      const result = await reports.run(T.PAY_REGISTER, COMPANY, page(april));
      expect(result.list.map((r) => [r.employee_number, r.payroll_type])).toEqual([
        ['87881', 'Regular'],
        ['87885', 'Full & Final Settlement'],
      ]);
      expect(result.list[0]).toMatchObject({
        employee_name: 'Kishore Kumar',
        employee_user_id: KISHORE,
        date_of_joining: '2026-01-01',
        pay_group: 'Reports Group',
        employment_status: 'Working',
        worker_type: 'Permanent',
        job_title: 'QA Engineer',
        department: 'QE',
        sub_department: 'Not Available',
        location: 'Delhi location',
        gender: 'Male',
        date_of_birth: '1994-05-12',
        payroll_month: 'Apr 2026',
        pan_number: 'ABCDE1234F',
        payable_units: 29,
        lop_days: 1,
        lop_reversal_days: 1,
        remuneration_amount: 70000,
        comp_basic: 50000,
        comp_hra: 20000,
        one_time_payments: 5000,
        arrears: 1200,
        gross_a: 76200,
        pf_employee: 1800,
        total_contributions_b: 2000,
        total_income_tax: 4500,
        total_deductions_c: 5000,
        bonus: 10000,
        overtime: 1500,
        cash_advance_d: 0,
        total_reimbursements_f: 2000,
        total_net_pay: 82700,
      });
      expect(result.list[1]).toMatchObject({ date_of_birth: null, comp_basic: 15000 });
      expect(result.columns.map((c) => c.key)).toContain('comp_basic');

      const ids = async (extra: Partial<PayrollRunReportRequestDTO>) =>
        (await reports.run(T.PAY_REGISTER, COMPANY, page({ ...april, ...extra }))).list.map(
          (r) => r.employee_number,
        );
      expect(await ids({ search: 'mahesh' })).toEqual(['87885']);
      expect(await ids({ country: 'IN' })).toHaveLength(2);
      expect(await ids({ column_filters: { payroll_type: 'final' } })).toEqual(['87885']);
      expect(await ids({ pay_group_ids: OTHER_PAY_GROUP })).toEqual([]);
      expect(await ids({ month: PayrollMonth.FEB })).toEqual([]);
    });

    it('financial details, monthly cost and group wise actuals add bank, statutory and cost columns', async () => {
      const financial = await reports.run(T.PAY_REGISTER_FINANCIAL, COMPANY, page(april));
      expect(financial.list[0]).toMatchObject({
        uan: '100123456789',
        payment_mode: 'Bank Transfer',
        bank_name: 'Punjab National Bank',
        ifsc_code: 'PUNB0295800',
      });
      const cost = await reports.run(T.MONTHLY_COST, COMPANY, page(april));
      expect(cost.list[0]).toMatchObject({
        designation: 'QA Engineer',
        pf_employer: 1800,
        total_outside_component_g: 15300,
        total_cost: 91500,
      });
      const group = await reports.run(T.GROUP_WISE_ACTUALS, COMPANY, page(april));
      expect(group.list[0]).toMatchObject({
        time_type: 'Full Time',
        state: 'Delhi',
        bank: 'Punjab National Bank',
        bank_account_no: '2956001234567890',
        esi_number: '3100123456',
        pf_number: 'DL/CPM/123',
        pf_uan_number: '100123456789',
        total_cost: 91500,
      });
    });

    it('annual cost and cost report sum the finalized months per employee', async () => {
      const annual = await reports.run(
        T.ANNUAL_COST,
        COMPANY,
        page({ pay_group_ids: PAY_GROUP, financial_year: '2025-2026' }),
      );
      expect(annual.list.map((r) => [r.employee_number, r.gross_a])).toEqual([
        ['87881', 70000],
        ['87885', 30000],
      ]);
      const range = await reports.run(
        T.COST_REPORT,
        COMPANY,
        page({
          pay_group_ids: PAY_GROUP,
          from_year: '2026',
          from_month: PayrollMonth.MAR,
          to_year: '2026',
          to_month: PayrollMonth.APR,
        }),
      );
      expect(range.list[0]).toMatchObject({
        gross_a: 146200,
        total_net_pay: 146700,
        comp_basic: 100000,
      });
      expect(range.list[1]).toMatchObject({
        gross_a: 45000,
        payroll_type: 'Full & Final Settlement, Regular',
      });
    });

    it('arrears, one-time payments and deductions, overtime and shift allowance', async () => {
      const arrear = await reports.run(T.ARREAR, COMPANY, page(april));
      expect(arrear.list).toHaveLength(1);
      expect(arrear.list[0]).toMatchObject({
        employee_number: '87881',
        arrear_details: 'LOP Reversal (Mar 2026): 1,200',
        arrears: 1200,
      });
      const payments = await reports.run(T.ONE_TIME_PAYMENTS, COMPANY, page(april));
      expect(payments.list).toEqual([
        expect.objectContaining({
          employee_number: '87881',
          payment_name: 'Joining Bonus',
          payroll_type: 'Regular',
          amount: 5000,
          comment: 'Welcome bonus',
        }),
      ]);
      const deductions = await reports.run(T.ONE_TIME_DEDUCTIONS, COMPANY, page(april));
      expect(deductions.list).toEqual([
        expect.objectContaining({
          deduction_name: 'Canteen Recovery',
          amount: 500,
          comment: 'Canteen March',
        }),
      ]);
      const overtime = await reports.run(T.OVERTIME_PAYMENTS, COMPANY, page(april));
      expect(overtime.list).toEqual([
        expect.objectContaining({
          employee_number: '87881',
          overtime_month: 'Apr 2026',
          overtime_hours: 6,
          calculated_amount: 1500,
          adjusted_amount: 1500,
          total_amount: 1500,
          details: 'Pay · Approved OT',
        }),
      ]);
      const shift = await reports.run(T.SHIFT_ALLOWANCE_PAYMENTS, COMPANY, page(april));
      expect(shift.list).toEqual([
        expect.objectContaining({
          employee_number: '87881',
          calculated_amount: 0,
          adjusted_amount: 700,
          total_amount: 700,
          details: 'Night shifts',
          payroll_type: 'Regular',
        }),
      ]);
    });

    it('component compare: gross, days, % change, reason and component differences', async () => {
      const result = await reports.run(T.EMPLOYEE_COMPONENT_COMPARE, COMPANY, page(compare));
      expect(result.columns.find((c) => c.key === 'gross_pay_one')?.label).toBe(
        'Gross Pay-Mar 2026',
      );
      expect(result.list[0]).toMatchObject({
        employee_number: '87881',
        gross_pay_one: 70000,
        payable_days_one: 31,
        lop_days_one: 0,
        gross_pay_two: 76200,
        payable_days_two: 29,
        lop_days_two: 1,
        change: 8.86,
        reason: 'LOP days changed; Arrears; One time payments',
        details: 'Joining Bonus: +5,000; Arrears: +1,200',
      });
      expect(result.list[1]).toMatchObject({
        employee_number: '87885',
        gross_pay_two: 15000,
        change: -50,
        details: 'Basic: -15,000',
      });
    });

    it('gross and contribution reconciliations, journal voucher', async () => {
      const gross = await reports.run(T.GROSS_COMPONENT_RECONCILIATION, COMPANY, page(compare));
      expect(gross.columns.map((c) => c.label)).toEqual([
        'Components',
        'Accounting Code',
        'Mar 2026',
        'Apr 2026',
      ]);
      expect(gross.list).toEqual([
        { components: 'Basic', accounting_code: '4001', month_one: 80000, month_two: 65000 },
        { components: 'HRA', accounting_code: '', month_one: 20000, month_two: 20000 },
        { components: 'Joining Bonus', accounting_code: '', month_one: 0, month_two: 5000 },
        {
          components: 'Arrears (LOP Reversal)',
          accounting_code: '',
          month_one: 0,
          month_two: 1200,
        },
        { components: 'Gross(A)', accounting_code: '', month_one: 100000, month_two: 91200 },
      ]);
      const searched = await reports.run(
        T.GROSS_COMPONENT_RECONCILIATION,
        COMPANY,
        page({ ...compare, search: 'basic' }),
      );
      expect(searched.list.map((r) => r.components)).toEqual(['Basic']);

      const contributions = await reports.run(
        T.CONTRIBUTION_DEDUCTION_RECONCILIATION,
        COMPANY,
        page(compare),
      );
      expect(contributions.list).toEqual([
        { components: 'PF Employee', accounting_code: '2001', month_one: 3600, month_two: 1800 },
        { components: 'PF - Employer', accounting_code: '', month_one: 3600, month_two: 1800 },
        { components: 'Professional Tax', accounting_code: '', month_one: 400, month_two: 200 },
        { components: 'Income Tax', accounting_code: '', month_one: 4000, month_two: 4500 },
        { components: 'Canteen Recovery', accounting_code: '', month_one: 0, month_two: 500 },
      ]);

      const voucher = await reports.run(T.JOURNAL_VOUCHER, COMPANY, page({ ...april, limit: 100 }));
      expect(voucher.list.map((r) => [r.section, r.component, r.amount])).toEqual([
        ['Earnings', 'Basic', 65000],
        ['Earnings', 'HRA', 20000],
        ['Earnings', 'Joining Bonus', 5000],
        ['Earnings', 'Arrears (LOP Reversal)', 1200],
        ['Earnings', 'Gross(A)', 91200],
        ['Contributions', 'PF Employee', 1800],
        ['Contributions', 'Professional Tax', 200],
        ['Contributions', 'Total Contributions(B)', 2000],
        ['Employer Contributions', 'PF - Employer', 1800],
        ['Employer Contributions', 'Total Employer Contributions', 1800],
        ['Deductions', 'Income Tax', 4500],
        ['Deductions', 'Canteen Recovery', 500],
        ['Deductions', 'Total Deductions(C)', 5000],
        ['Other Components', 'Bonus', 10000],
        ['Other Components', 'Overtime', 1500],
        ['Other Components', 'Total Reimbursements(F)', 2000],
        ['Net Pay', 'Total Net Pay', 155700],
      ]);
      expect(voucher.list[0].accounting_code).toBe('4001');
    });

    it('payroll status, exits, new joinees, head count and employee reconciliation', async () => {
      const status = await reports.run(T.EMPLOYEE_PAYROLL_STATUS, COMPANY, page(april));
      expect(
        status.list.map((r) => [r.employee_number, r.month_name, r.payroll_status, r.reason]),
      ).toEqual([
        ['87881', 'Apr - 2026', 'Executed', ''],
        ['87883', 'Apr - 2026', 'On Hold', 'Salary processing on hold'],
        ['87885', 'Apr - 2026', 'Executed', ''],
      ]);
      const exits = await reports.run(T.EXITS_PAYROLL_STATUS, COMPANY, page(april));
      expect(exits.list).toEqual([
        expect.objectContaining({
          employee_number: '87885',
          exit_date: '2026-04-15',
          payroll_status: 'Executed',
        }),
      ]);
      const joinees = await reports.run(T.NEW_JOINEES_PAYROLL_STATUS, COMPANY, page(april));
      expect(joinees.list).toEqual([
        expect.objectContaining({
          employee_number: '87883',
          date_of_joining: '2026-04-10',
          payroll_status: 'On Hold',
        }),
      ]);

      const march = await reports.run(
        T.HEAD_COUNT,
        COMPANY,
        page({ ...april, month: PayrollMonth.MAR }),
      );
      expect(march.list.map((r) => r.status)).toEqual(['New Inclusion', 'New Inclusion']);
      expect(march.summary).toEqual({ total_count: 2, new_inclusions: 2, new_exclusions: 0 });
      const aprilCount = await reports.run(T.HEAD_COUNT, COMPANY, page(april));
      expect(aprilCount.list.map((r) => [r.employee_number, r.status, r.exit_date])).toEqual([
        ['87881', 'Existing', null],
        ['87885', 'Existing', '2026-04-15'],
      ]);

      const reconciliation = await reports.run(T.EMPLOYEE_RECONCILIATION, COMPANY, page(april));
      expect(reconciliation.list.map((r) => [r.description, r.count])).toEqual([
        ['1. Employees processed in Mar 2026', 2],
        ['2. Employees processed in Apr 2026', 2],
        ['3. Employees joined and not excluded', 0],
        ['4. Employees joined last month and processed for the first time this month', 0],
        [
          '5. Employees excluded last month but not resigned this month and not excluded this month',
          0,
        ],
        [
          '6. Employees resigned last month but still a part of previous month and not in this month',
          0,
        ],
        ['7. Employees in last month and excluded this month', 0],
        ['8. Employees in last month and resigned this month', 1],
        ['9. Employees in current month and joined after this month', 0],
      ]);
    });

    it('batch payment, earned bonus, gratuity and leave encashment', async () => {
      const batches = await reports.run(T.MONTHLY_BATCH_PAYMENT, COMPANY, page(april));
      expect(
        batches.list.map((r) => [
          r.batch_name,
          r.batch_status,
          r.employee_number,
          r.bank_details,
          r.salary,
        ]),
      ).toEqual([
        ['April Bank Transfer', 'Paid', '87881', 'HDFC Bank · 50100012345678 · HDFC0001234', 82700],
        ['Non Batched Employees', 'Batch Not Created', '87885', 'N/A', 73000],
      ]);

      const bonus = await reports.run(
        T.EARNED_BONUS,
        COMPANY,
        page({ pay_group_ids: PAY_GROUP, bonus_type: 'diwali bonus', bonus_cycle: '2025-2026' }),
      );
      expect(bonus.list).toEqual([
        expect.objectContaining({
          employee_number: '87881',
          total_accrued_amount: 30000,
          payment_status: 'Partially Paid',
          payout_month: 'Feb 2026',
          amount_paid: 25000,
          remaining_amount: 5000,
        }),
      ]);

      const gratuity = await reports.run(T.GRATUITY, COMPANY, page(april));
      expect(gratuity.list).toEqual([
        expect.objectContaining({
          employee_number: '87885',
          legal_entity: 'Keka',
          country: 'India',
          date_of_exit: '2026-04-15',
          selected_month: 'Apr 2026',
          years_of_service: 0.28,
          last_drawn_salary: 30000,
          gratuity_payable: 50000,
          payment_status: 'Pending',
          paid_amount: 0,
        }),
      ]);

      const encashment = await reports.run(
        T.LEAVE_ENCASHMENT,
        COMPANY,
        page({ pay_group_ids: PAY_GROUP, from_date: '2026-04-01', to_date: '2026-04-30' }),
      );
      expect(encashment.list).toEqual([
        expect.objectContaining({
          employee_number: '87885',
          leave_type: 'Paid Leave',
          no_of_days: 10,
          leave_encashment_policy: 'Not Available',
          amount: 8000,
          pay_out_month: 'Apr 2026',
        }),
      ]);
    });

    it('company columns and filter options come from the company’s own data', async () => {
      const columns = await reports.companyColumns(T.PAY_REGISTER, ME);
      const keys = columns.map((c) => c.key);
      expect(keys.slice(keys.indexOf('remuneration_amount'), keys.indexOf('gross_a'))).toEqual([
        'remuneration_amount',
        'comp_basic',
        'comp_hra',
        'other_earnings',
        'one_time_payments',
        'arrears',
      ]);
      expect(columns.find((c) => c.key === 'other_earnings')?.default_visible).toBe(false);
      const options = await reports.filterOptions(COMPANY);
      expect(options.payrollMonths).toEqual([
        { pay_group_id: PAY_GROUP, year: '2026', month: 'APR', label: 'Apr 2026' },
        { pay_group_id: PAY_GROUP, year: '2026', month: 'MAR', label: 'Mar 2026' },
      ]);
      expect(options.financialYears.map((y) => y.id)).toEqual(['2026-2027', '2025-2026']);
      expect(options.bonusTypes).toEqual([{ id: 'Diwali Bonus', label: 'Diwali Bonus' }]);
      expect(options.bonusCycles.map((y) => y.id)).toEqual(['2025-2026']);
      expect(options.payGroups.map((g) => g.id)).toEqual([PAY_GROUP]);
    });

    it('downloads Employee Component Compare and Gross Reconciliation as Excel with month headings', async () => {
      const job = await exports.start(
        ME,
        await reports.exportRequest(
          T.EMPLOYEE_COMPONENT_COMPARE,
          ME,
          ReportExportFormat.XLSX,
          compare,
          ['employee_number', 'gross_pay_one', 'gross_pay_two', 'change'],
        ),
      );
      expect(job).toMatchObject({ status: ReportExportJobStatus.COMPLETED, row_count: 2 });
      const file = await exports.download('PAYROLL_RUN', ME, job.report_export_job_id);
      const workbook = new ExcelJS.Workbook();
      await workbook.xlsx.load(file.content as never);
      expect((workbook.worksheets[0].getRow(1).values as unknown[]).filter(Boolean)).toEqual([
        'Employee Number',
        'Gross Pay-Mar 2026',
        'Gross Pay-Apr 2026',
        '% Change',
      ]);

      const summary = await exports.start(
        ME,
        await reports.exportRequest(
          T.GROSS_COMPONENT_RECONCILIATION,
          ME,
          ReportExportFormat.XLSX,
          compare,
        ),
      );
      expect(summary).toMatchObject({ status: ReportExportJobStatus.COMPLETED, row_count: 5 });
    });

    describe('YTD reports', () => {
      const range = {
        pay_group_ids: PAY_GROUP,
        from_year: '2026',
        from_month: PayrollMonth.MAR,
        to_year: '2026',
        to_month: PayrollMonth.APR,
      };
      const ytd = () => new PayrollYtdReportService(db);

      it('gross, PF and TDS YTD: totals and one column per month of finalized payroll', async () => {
        const gross = await ytd().run(Y.GROSS, COMPANY, page(range));
        expect(gross.columns.slice(-3)).toEqual([
          { key: 'gross_total', label: 'GROSS TOTAL' },
          { key: 'mar_2026', label: 'mar 2026' },
          { key: 'apr_2026', label: 'apr 2026' },
        ]);
        expect(gross.list.map((r) => r.employee_number)).toEqual(['87881', '87885']);
        expect(gross.list[0]).toMatchObject({
          date_of_joining: '2026-01-01',
          pay_group: 'Reports Group',
          gross_total: 146200,
          mar_2026: 70000,
          apr_2026: 76200,
        });
        expect(gross.list[1]).toMatchObject({ mar_2026: 30000 });

        const pf = await ytd().run(Y.PF, COMPANY, page(range));
        expect(pf.list[0]).toMatchObject({
          pf_employee_total: 3600,
          pf_employer_total: 3600,
          mar_2026_pf_employee: 1800,
          mar_2026_pf_employer: 1800,
          apr_2026_pf_employee: 1800,
          apr_2026_pf_employer: 1800,
        });
        expect(pf.columns.map((c) => c.label)).toContain('apr 2026 PF Employer');

        const tds = await ytd().run(Y.TDS, COMPANY, page({ ...range, search: 'kish' }));
        expect(tds).toMatchObject({
          total: 1,
          list: [{ employee_number: '87881', total_tds: 8500, mar_2026: 4000, apr_2026: 4500 }],
        });
        await expect(
          ytd().run(Y.TDS, COMPANY, page({ ...range, to_month: undefined, to_year: undefined })),
        ).rejects.toThrow('Please select To Year, To Month and click run to view the report');
      });

      it('salary YTD sums components; month-on-month has a row per employee and month', async () => {
        const salary = await ytd().run(Y.SALARY, COMPANY, page({ ...range, country: 'IN' }));
        expect(salary.list[0]).toMatchObject({
          employee_number: '87881',
          comp_basic: 100000,
          comp_hra: 40000,
          pf_employee: 3600,
          pf_employer: 3600,
          total_income_tax: 8500,
          details: 'Mar 2026, Apr 2026',
        });

        const mom = await ytd().run(Y.MONTH_ON_MONTH, COMPANY, page(range));
        expect(mom.list.map((r) => [r.employee_number, r.payroll_month])).toEqual([
          ['87881', 'Mar 2026'],
          ['87881', 'Apr 2026'],
          ['87885', 'Mar 2026'],
          ['87885', 'Apr 2026'],
        ]);
        expect(mom.list[1]).toMatchObject({
          pan_number: 'ABCDE1234F',
          uan: '100123456789',
          payable_units: 29,
          gross_total: 76200,
          comp_basic: 50000,
          gross_a: 76200,
          pf_employee: 1800,
          pf_employer: 1800,
          total_income_tax: 4500,
          total_net_pay: 82700,
        });
        const keys = mom.columns.map((c) => c.key);
        expect(keys.indexOf('pf_employer')).toBe(keys.indexOf('pf_employee') + 1);
      });

      it('downloads the Gross YTD report as Excel with month headings', async () => {
        const request = await ytd().exportRequest(Y.GROSS, ME, ReportExportFormat.XLSX, range, [
          'employee_number',
          'gross_total',
          'mar_2026',
          'apr_2026',
        ]);
        const job = await exports.start(ME, request);
        expect(job).toMatchObject({ status: ReportExportJobStatus.COMPLETED, row_count: 2 });
        const file = await exports.download('PAYROLL_YTD', ME, job.report_export_job_id);
        const workbook = new ExcelJS.Workbook();
        await workbook.xlsx.load(file.content as never);
        const sheet = workbook.worksheets[0];
        expect((sheet.getRow(1).values as unknown[]).filter(Boolean)).toEqual([
          'Employee Number',
          'GROSS TOTAL',
          'mar 2026',
          'apr 2026',
        ]);
        expect((sheet.getRow(2).values as unknown[]).filter((v) => v !== undefined)).toEqual([
          '87881',
          146200,
          70000,
          76200,
        ]);
      });
    });

    describe('Income tax and audit reports', () => {
      const fy = { pay_group_ids: PAY_GROUP, financial_year: '2026-2027' };
      const tax = () => new IncomeTaxReportService(db);
      const auditReports = () => new PayrollAuditReportService(db);
      const declaration = (row: Record<string, unknown>) =>
        insert('employee_finance_declarations', {
          organization_id: COMPANY,
          employee_id: KISHORE,
          financial_year: '2026-27',
          category: 'INVESTMENT',
          status: 'SUBMITTED',
          details: {},
          proofs: [],
          ...row,
        });

      beforeAll(async () => {
        // HRMS's payroll tax snapshot on Kishore's April calculation.
        await db.query(
          `UPDATE "${schema}".payroll_employee_calculations
           SET calculation_json = jsonb_set(jsonb_set(calculation_json, '{taxAndStat,incomeTax}', $1::jsonb),
             '{taxAndStat,regular}', '{"tds": 4500}'::jsonb)
           WHERE employee_id = $2 AND payroll_month = 4 AND gross_earnings = 76200`,
          [
            JSON.stringify({
              regime: 'OLD',
              annualGross: 900000,
              taxableIncome: 600000,
              annualTax: 54000,
              standardDeduction: 50000,
              chapterVIA: 150000,
              rebate: 0,
              surcharge: 0,
              cess: 2000,
            }),
            KISHORE,
          ],
        );
        await declaration({
          section_key: 'tax_regime_selection',
          section: 'TAX_REGIME',
          details: { taxRegime: 'OLD' },
          tax_regime: 'OLD',
        });
        await declaration({
          section_key: 'house_property_rented',
          section: 'HRA',
          declared_amount: 240000,
          approved_amount: 240000,
          status: 'APPROVED',
          proofs: [{ fileName: 'rent.pdf' }],
          details: {
            rentalPeriod: { fromMonth: 4, toMonth: 3, fromLabel: 'Apr 2026', toLabel: 'Mar 2027' },
            totalRent: 240000,
            address: { line1: '12 MG Road', city: 'New Delhi' },
            owners: [
              {
                name: 'Ramesh',
                panNumber: 'ABCPR1234K',
                addressSameAsRentalAddress: true,
                declarationLetter: { documentId: 'doc-1', fileName: 'letter.pdf' },
              },
            ],
          },
        });
        await declaration({
          section_key: 'chapter_via_80c',
          section: '80C',
          declared_amount: 150000,
          approved_amount: 100000,
          status: 'APPROVED',
          proofs: [{ fileName: 'ppf.pdf' }],
        });
        await declaration({
          section_key: 'other_deduction_80d',
          section: '80D',
          declared_amount: 25000,
        });
        await declaration({
          section_key: 'house_property_owned',
          section: 'SECTION_24',
          declared_amount: 50000,
          status: 'REJECTED',
          details: {
            loanInterest: { lenderName: 'HDFC', lenderPan: 'AAACH1234Q', interestAmount: 50000 },
          },
        });
        await declaration({
          section_key: 'chapter_via_80c',
          section: '80C',
          declared_amount: 99999,
          status: 'DRAFT',
        });
        await declaration({
          section_key: 'previous_employment',
          section: 'Previous Employment',
          category: 'PREVIOUS_EMPLOYMENT',
          declared_amount: 100000,
          details: {
            months: [
              {
                month: 4,
                year: 2026,
                values: {
                  gross: 60000,
                  employeeProvidentFund: 1800,
                  professionalTax: 200,
                  incomeTax: 3000,
                },
              },
              { month: 'MAY-2026', gross: 40000 },
            ],
          },
        });
        await declaration({
          employee_id: MAHESH,
          section_key: 'house_property_owned',
          section: 'SECTION_24',
          declared_amount: 80000,
          approved_amount: 80000,
          status: 'APPROVED',
          proofs: [{ fileName: 'interest.pdf' }],
          details: {
            loanInterest: {
              lenderName: 'SBI',
              lenderPan: 'AAACS1234Q',
              purpose: 'HOME_CONSTRUCTION_OR_PURCHASE',
              interestAmount: 80000,
            },
          },
        });
        await declaration({
          organization_id: OTHER_COMPANY,
          employee_id: OTHER_EMPLOYEE,
          section_key: 'chapter_via_80c',
          section: '80C',
          declared_amount: 777,
        });
        for (const deleted of [false, true])
          await insert('payroll_run_input', {
            payroll_run_input_code: `TDS-${deleted}`,
            organization_id: COMPANY,
            pay_group_id: PAY_GROUP,
            section: 'TDS_OVERRIDE',
            employee_id: KISHORE,
            run_start_date: '2026-04-01',
            run_end_date: '2026-04-30',
            pay_period: '2026-04',
            amount: deleted ? 1 : 6000,
            comment: 'Higher TDS requested',
            ...(deleted ? { deleted_at: new Date('2026-04-02T00:00:00Z') } : {}),
          });
        await insert('payment_info_audit_log', {
          company_id: COMPANY,
          employee_user_id: KISHORE,
          module: 'PAYMENT_INFO',
          action: 'UPDATE',
          performed_by_name: 'Payroll Admin',
          changes: [
            { fieldName: 'Bank Name', oldValue: 'HDFC', newValue: 'ICICI' },
            { fieldName: 'Account Number', oldValue: '111', newValue: '222' },
          ],
          created_at: '2026-12-20T06:00:00Z',
        });
        await insert('statutory_info_audit_log', {
          company_id: COMPANY,
          employee_user_id: MAHESH,
          module: 'STATUTORY_INFO',
          action: 'UPDATE',
          activity_type: 'PF_DETAILS',
          section: 'PF',
          changes: [{ fieldName: 'UAN', oldValue: '', newValue: '100200300400' }],
          created_at: '2026-12-21T06:00:00Z',
        });
        await insert('payment_info_audit_log', {
          company_id: COMPANY,
          employee_user_id: KISHORE,
          module: 'PAYMENT_INFO',
          action: 'UPDATE',
          changes: [{ fieldName: 'IFSC', oldValue: 'A', newValue: 'B' }],
          created_at: '2026-10-01T06:00:00Z',
        });
      });

      it('annual HRA and annual income tax from declarations and the payroll tax computation', async () => {
        const hra = await tax().run(IT.ANNUAL_HRA, COMPANY, page(fy));
        expect(hra.list.find((r) => r.employee_number === '87881')).toMatchObject({
          pan_number: 'ABCDE1234F',
          income_tax_regime: 'Old Regime',
          total_hra_exempted: 20000,
        });

        const annual = await tax().run(IT.ANNUAL_TAX, COMPANY, page(fy));
        expect(annual.list.map((r) => r.employee_number)).toEqual(['87881', '87883', '87885']);
        expect(annual.list[0]).toMatchObject({
          actual_salary: 76200,
          projected_salary: 823800,
          earnings_from_current_employer: 900000,
          earnings_from_previous_employer: 100000,
          total_earnings: 1000000,
          total_allowance_exemption: 20000,
          total_section_16_exemption: 50200,
          taxable_income_under_head_salaries: 929800,
          section24_exemption: 0,
          group1_5lac_exemptions: 100000,
          other_tax_exemptions: 50000,
          total_taxable_income_under_all_heads: 600000,
          tax_on_taxable_income: 52000,
          income_tax: 52000,
          cess: 2000,
          total_tax_liability: 54000,
          income_tax_paid: 4333.33,
          cess_paid: 166.67,
          total_tax_paid: 4500,
          total_tax_payable: 49500,
          error_message: '',
        });
        expect(annual.list[1]).toMatchObject({
          total_tax_liability: null,
          error_message: 'No finalized payroll in the financial year.',
        });
        expect(annual.list[2].error_message).toBe(
          'Income tax was not calculated in the finalized payroll of the financial year.',
        );

        const detailed = await tax().run(
          IT.ANNUAL_TAX_DETAILED,
          COMPANY,
          page({ ...fy, search: 'kishore' }),
        );
        expect(detailed.list[0]).toMatchObject({
          comp_basic: 50000,
          arrears: 1200,
          provident_fund_employer_s_share: 1800,
          '19_formerly_16_ia_standard_deduction': 50000,
          total_tds_deducted: 4500,
        });
      });

      it('declarations: summary, detailed, breakup and proof submission status', async () => {
        const summary = await tax().run(
          IT.DECLARATION_SUMMARY,
          COMPANY,
          page({ ...fy, search: 'kishore' }),
        );
        expect(summary.list[0]).toMatchObject({
          requested_claim: 465000,
          approved_claim: 340000,
          rejected_claim: 50000,
          pending_claim: 25000,
          document_count: 2,
        });
        const detailed = await tax().run(
          IT.DECLARATION_DETAILED,
          COMPANY,
          page({ ...fy, search: 'kishore' }),
        );
        expect(detailed.list[0].details).toContain('80C: Declared 150000, Approved 100000');

        const proofs = await tax().run(IT.PROOF_SUBMISSION, COMPANY, page(fy));
        expect(
          proofs.list.map((r) => [
            r.employee_number,
            r.no_of_declarations_made,
            r.no_of_proofs_submitted,
            r.proof_submission_status,
          ]),
        ).toEqual([
          ['87881', 3, 2, 'Pending'],
          ['87883', 0, 0, 'Completed'],
          ['87885', 1, 1, 'Completed'],
        ]);
        const pending = await tax().run(
          IT.PROOF_SUBMISSION,
          COMPANY,
          page({ ...fy, proof_submission_status: 'PENDING' }),
        );
        expect(pending.list.map((r) => r.employee_number)).toEqual(['87881']);
      });

      it('rent and landlords, lenders, previous employment and TDS overrides', async () => {
        const rent = await tax().run(IT.RENT_LANDLORD, COMPANY, page(fy));
        expect(rent.list).toEqual([
          expect.objectContaining({
            employee_number: '87881',
            from_month: 'Apr 2026',
            to_month: 'Mar 2027',
            address: '12 MG Road',
            city: 'New Delhi',
            rent_paid: 240000,
            landlord_name: 'Ramesh',
            landlord_address: '12 MG Road, New Delhi',
            landlord_pan: 'ABCPR1234K',
            signed_declaration: 'Yes',
          }),
        ]);
        const lenders = await tax().run(IT.LENDER_DETAILS, COMPANY, page(fy));
        expect(lenders.list).toEqual([
          expect.objectContaining({
            employee_number: '87885',
            lender_name: 'SBI',
            lender_pan_number: 'AAACS1234Q',
            purpose_of_loan: 'Home Construction Or Purchase',
          }),
        ]);
        const previous = await tax().run(IT.PREVIOUS_EMPLOYMENT, COMPANY, page(fy));
        expect(
          previous.list.map((r) => [r.month, r.gross_amount, r.net_pay, r.financial_year]),
        ).toEqual([
          ['Apr 2026', 60000, 55000, 'APR 2026 - MAR 2027'],
          ['May 2026', 40000, 40000, 'APR 2026 - MAR 2027'],
        ]);
        const may = await tax().run(
          IT.PREVIOUS_EMPLOYMENT,
          COMPANY,
          page({ ...fy, year: '2026', month: PayrollMonth.MAY }),
        );
        expect(may.list.map((r) => r.month)).toEqual(['May 2026']);
        const overrides = await tax().run(IT.TDS_OVERRIDES, COMPANY, page(fy));
        expect(overrides.list).toEqual([
          expect.objectContaining({
            employee_number: '87881',
            gross_salary: 76200,
            regular_tds: 4500,
            tds_override: 6000,
            override_range: 'Apr 2026',
            comment: 'Higher TDS requested',
          }),
        ]);
      });

      it('monthly tax statement splits the TDS and totals it; unavailable reports return 501', async () => {
        const statement = await tax().run(IT.MONTHLY_TAX_STATEMENT, COMPANY, page(april));
        expect(statement.list[0]).toMatchObject({
          employee_number: '87881',
          payroll_type: 'Regular',
          tax_regime: 'Old Regime',
          grossamount: 76200,
          raw_tax: 4333.33,
          surcharge: 0,
          cess: 166.67,
          income_tax: 4500,
        });
        expect(statement.summary).toEqual({
          total_tax_amount: 4500,
          total_raw_tax: 4333.33,
          total_surcharge: 0,
          total_cess: 166.67,
        });
        expect(() => tax().assertAvailable(IT.TAX_SURGE)).toThrow(
          'Tax Surge Report is not available',
        );
      });

      it('finance audit: one row per changed field in the legal entity and date range; downloads', async () => {
        const filters = {
          legal_entity_ids: LEGAL_ENTITY,
          date_preset: undefined,
          from_date: '2026-12-01',
          to_date: '2026-12-22',
        };
        const result = await auditReports().run(AUDIT, COMPANY, page(filters));
        expect(
          result.list.map((r) => [r.ee_number, r.activity, r.field_name, r.new_value]),
        ).toEqual([
          ['87885', 'Pf Details', 'UAN', '100200300400'],
          ['87881', 'Payment Information', 'Bank Name', 'ICICI'],
          ['87881', 'Payment Information', 'Account Number', '222'],
        ]);
        expect(result.list[1]).toMatchObject({
          date: '2026-12-20',
          module: 'Payment Info',
          action: 'Update',
          old_value: 'HDFC',
          performed_by: 'Payroll Admin',
        });
        await expect(auditReports().run(AUDIT, COMPANY, page({}))).rejects.toThrow(
          'Please select Legal entity, Date Range and click Run to download the report',
        );
        const job = await exports.start(
          ME,
          await auditReports().exportRequest(AUDIT, ME, ReportExportFormat.XLSX, filters),
        );
        expect(job).toMatchObject({ status: ReportExportJobStatus.COMPLETED, row_count: 3 });
      });
    });

    describe('PF statutory forms', () => {
      const EST = 'DLCPM0012345000';
      const pf = () => new PfStatutoryReportService(db);
      const aprilPf = { ...april, pf_establishment_id: EST };

      beforeAll(async () => {
        await insert('payroll_contribution_setting', {
          organization_id: COMPANY,
          payroll_pay_group_id: PAY_GROUP,
          contribution_type: 'PF',
          is_enabled: true,
          contribution_rate: 12,
          employer_rate: 12,
          wage_limit_amount: 15000,
          type_settings: { establishment_id: EST },
        });
        await db.query(
          `UPDATE "${schema}".user_payroll SET eps_member = true, abry_eligible = true,
             pf_joining_date = '2026-01-01' WHERE user_id = $1`,
          [KISHORE],
        );
        await insert('employee_identity_document', {
          user_id: KISHORE,
          company_id: COMPANY,
          photo_id_type: 'AADHAAR',
          id_number: '123412341234',
          name_on_card: 'Kishore Kumar',
          enrollment_number: '1111/22222/33333',
        });
        await insert('user_family', {
          user_id: MAHESH,
          name: 'Suresh Kapoor',
          relation: 'FATHER',
          gender: 'M',
        });
      });

      it('ECR V2 and Arrear ECR: EPFO wages and shares, and the #~# text file', async () => {
        const v2 = await pf().run(
          PF.ECR,
          COMPANY,
          page({ ...aprilPf, ecr_file_type: 'ECR_V2' } as never),
        );
        expect(v2.list).toEqual([
          {
            uan: '100123456789',
            employee_name: 'Kishore Kumar',
            employee_user_id: KISHORE,
            gross_wages: 76200,
            epf_wages: 15000,
            eps_wages: 15000,
            edli_wages: 15000,
            ee_share_remitted: 1800,
            eps_contribution_remitted: 1250,
            er_share_remitted: 550,
            ncp_days: 1,
            refunds: 0,
          },
        ]);
        const arrear = await pf().run(
          PF.ECR,
          COMPANY,
          page({ ...aprilPf, ecr_file_type: 'ARREAR_ECR' } as never),
        );
        expect(arrear.list[0]).toMatchObject({
          gross_wages: 1200,
          ee_share_remitted: 28,
          ncp_days: 0,
        });
        const other = await pf().run(
          PF.ECR,
          COMPANY,
          page({ ...april, pf_establishment_id: 'OTHER', ecr_file_type: 'ECR_V2' } as never),
        );
        expect(other.total).toBe(0);
        const file = await exports.buildFile(
          await pf().exportRequest(PF.ECR, ME, ReportExportFormat.TXT, {
            ...aprilPf,
            ecr_file_type: 'ECR_V2',
          }),
        );
        expect(file.mime_type).toContain('text/plain');
        expect(file.buffer.toString()).toBe(
          '100123456789#~#Kishore Kumar#~#76200#~#15000#~#15000#~#15000#~#1800#~#1250#~#550#~#1#~#0\n',
        );
      });

      it('remittance tiles, summary, admin charges and arrears', async () => {
        const remittance = await pf().run(PF.REMITTANCE, COMPANY, page(aprilPf as never));
        expect(
          remittance.list.map((r) => [r.employee_number, r.employee_contributing_to_pf]),
        ).toEqual([
          ['87881', 'Yes'],
          ['87885', 'No'],
        ]);
        expect(remittance.summary).toEqual({
          total_epf_a_c_1: 2350,
          total_eps_a_c_10: 1250,
          total_edlis_contribution_a_c_21: 75,
          total_epf_admin_charges_a_c_2: 75,
          total_epf_admin_charges_payable_a_c_2: 500,
          non_contributing_employees: 1,
          non_contributing_gross: 15000,
        });
        const summary = await pf().run(PF.SUMMARY, COMPANY, page(aprilPf as never));
        expect(summary.list).toEqual([
          expect.objectContaining({
            uan_number: '100123456789',
            pf_number: 'DL/CPM/123',
            abry_eligibility: 'Yes',
            payroll_type: 'Regular',
            pf_date_joined: '2026-01-01',
            pay_days: 29,
            employee_pf_share: 1800,
            employer_pf_share: 1800,
          }),
        ]);
        const admin = await pf().run(PF.ADMIN_CHARGES, COMPANY, page(aprilPf as never));
        expect(admin.list[0]).toMatchObject({
          edlis_charge_er_share_a_c_21: 75,
          epf_admin_charges_a_c_2: 75,
          total_admin_charge: 150,
          arrear_edlis_charge_er_share_a_c_21: 1,
          arrear_epf_admin_charges_a_c_2: 1,
          arrear_total_admin_charge: 2,
        });
        const arrears = await pf().run(PF.ARREAR, COMPANY, page(aprilPf as never));
        expect(arrears.list).toEqual([
          expect.objectContaining({ employee_number: '87881', pay_days: 1, employee_pf_share: 28 }),
        ]);
      });

      it('Forms 12A, 6A, 3A and the Aadhaar form', async () => {
        const twelveA = await pf().run(PF.FORM_12A, COMPANY, page(aprilPf as never));
        expect(
          twelveA.list.map((r) => [r.subscriber_movement, r.epf, r.pension_fund, r.edli]),
        ).toEqual([
          ['Number of subscribers as per last month', 2, 1, 2],
          ['Number of new subscribers during the month', 0, 0, 0],
          ['Number of subscribers who left service during the month', 1, 0, 1],
          ['Net total number of subscribers', 1, 1, 1],
          ['Wages on which contributions are payable', 15000, 15000, 15000],
          ['Contribution: employee share', 1800, 0, 0],
          ['Contribution: employer share', 550, 1250, 75],
          ['Administrative charges', 500, 0, 0],
        ]);
        const sixA = await pf().run(
          PF.FORM_6A,
          COMPANY,
          page({ ...aprilPf, month: PayrollMonth.MAR } as never),
        );
        expect(
          sixA.list.map((r) => [r.sr_no, r.a_c, r.wages_and_allowances, r.epf_difference]),
        ).toEqual([
          [1, 'DL/CPM/123', 15000, 550],
          [2, '', 15000, 1800],
        ]);
        const threeA = await pf().run(
          PF.FORM_3A,
          COMPANY,
          page({
            pay_group_ids: PAY_GROUP,
            financial_year: '2025-2026',
            pf_establishment_id: EST,
          } as never),
        );
        expect(threeA.list.map((r) => [r.employee_number, r.month, r.member_epf])).toEqual([
          ['87881', 'Mar 2026', 1800],
          ['87885', 'Mar 2026', 1800],
        ]);
        const aadhaar = await pf().run(PF.AADHAAR_SUBMISSION, COMPANY, page(aprilPf as never));
        expect(aadhaar.list).toEqual([
          {
            sl_no: 1,
            pf_number: 'DL/CPM/123',
            name: 'Kishore Kumar',
            aadhaar_enrolment_no: '1111/22222/33333',
            name_as_on_aadhaar_card: 'Kishore Kumar',
            aadhaar_card_number: '123412341234',
            bank_account_number: '2956001234567890',
            ifsc_code: 'PUNB0295800',
          },
        ]);
        const job = await exports.start(
          ME,
          await pf().exportRequest(PF.AADHAAR_SUBMISSION, ME, ReportExportFormat.PDF, aprilPf),
        );
        expect(job).toMatchObject({ status: ReportExportJobStatus.COMPLETED, row_count: 1 });
      });

      it('joinees and exits: Forms 5 and 10 and the bulk upload forms', async () => {
        const form10 = await pf().run(PF.FORM_10, COMPANY, page(aprilPf as never));
        expect(form10.list).toEqual([
          expect.objectContaining({
            member_name: 'Mahesh Kapoor',
            father_s_husband_s_name: 'Suresh Kapoor',
            date_of_leaving_service: '2026-04-15',
            reason_for_leaving_service: 'Resignation',
          }),
        ]);
        const range = {
          pay_group_ids: PAY_GROUP,
          date_preset: 'CUSTOM',
          from_date: '2026-04-01',
          to_date: '2026-04-30',
        };
        const exitsForm = await pf().run(PF.EXIT_BULK_UPLOAD, COMPANY, page(range as never));
        expect(exitsForm.list).toEqual([
          { uan_number: '', exit_date: '2026-04-15', exit_reason_code: 'C' },
        ]);
        const form5 = await pf().run(PF.FORM_5, COMPANY, page(aprilPf as never));
        expect(
          form5.list.map((r) => [r.name_of_employee, r.date_of_joining_the_fund, r.sex]),
        ).toEqual([['Raj Kapoor', '2026-04-10', 'Male']]);
        const joinees = await pf().run(PF.JOINEE_BULK_UPLOAD, COMPANY, page(range as never));
        expect(joinees.list).toEqual([
          expect.objectContaining({
            member_name: 'Raj Kapoor',
            date_of_joining: '2026-04-10',
            gender: 'M',
            wages_on_joining: 70000,
            is_international_worker: 'N',
          }),
        ]);
        const options = await pf().filterOptions(COMPANY);
        expect(options).toMatchObject({
          pfEstablishments: [{ id: EST, label: EST, pay_group_ids: [PAY_GROUP] }],
        });
      });
    });

    describe('ESI statutory forms', () => {
      const EST = '7845132';
      const esi = () => new EsiStatutoryReportService(db);
      const aprilEsi = { ...april, establishment_id: EST };

      beforeAll(async () => {
        await insert('payroll_contribution_setting', {
          organization_id: COMPANY,
          payroll_pay_group_id: PAY_GROUP,
          contribution_type: 'ESI',
          is_enabled: true,
          type_settings: { establishment_id: EST },
        });
        const shares = JSON.stringify({ esiEmployee: 150, esiEmployer: 650 });
        await db.query(
          `UPDATE "${schema}".payroll_employee_calculations
           SET calculation_json = jsonb_set(jsonb_set(calculation_json,
             '{taxAndStat,effective}', (calculation_json #> '{taxAndStat,effective}') || $1::jsonb),
             '{taxAndStat,regular}', COALESCE(calculation_json #> '{taxAndStat,regular}', '{}'::jsonb) || $1::jsonb)
           WHERE employee_id = $2 AND payroll_month = 4 AND gross_earnings = 76200`,
          [shares, KISHORE],
        );
        await db.query(
          `UPDATE "${schema}".user_payroll SET esi_eligible = true WHERE user_id = $1`,
          [MAHESH],
        );
        await insert('payroll_run_input', {
          payroll_run_input_code: 'PAY_INPUT_ESI1',
          organization_id: COMPANY,
          pay_group_id: PAY_GROUP,
          section: 'ESI_OVERRIDE',
          payroll_run_id: APRIL_RUN,
          employee_id: KISHORE,
          run_start_date: '2026-04-01',
          run_end_date: '2026-04-30',
          pay_period: 'MONTHLY',
          amount: 111,
          comment: 'done',
          status: 'ACTIVE',
          details: { employee_override_amount: 111, employer_override_amount: 222 },
        });
      });

      it('monthly statement with totals, summary and Form 5', async () => {
        const statement = await esi().run(ESI.MONTHLY_STATEMENT, COMPANY, page(aprilEsi as never));
        expect(statement.list).toEqual([
          {
            employee_number: '87881',
            employee_name: 'Kishore Kumar',
            employee_user_id: KISHORE,
            insurance_number: '3100123456',
            location: 'Delhi location',
            payroll_type: 'Regular',
            employee_share: 150,
            employer_share: 650,
            esi_gross: 76200,
          },
        ]);
        expect(statement.summary).toEqual({
          total_employee_share: 150,
          total_employer_share: 650,
          total_esi_gross: 76200,
        });
        const summary = await esi().run(ESI.SUMMARY, COMPANY, page(aprilEsi as never));
        expect(summary.list[0]).toMatchObject({
          esi_number: '3100123456',
          pay_days: 29,
          employee_esi_share: 150,
          employer_esi_share: 650,
        });
        const form5 = await esi().run(ESI.CONTRIBUTION_REGISTER, COMPANY, page(aprilEsi as never));
        expect(form5.list).toEqual([
          expect.objectContaining({
            sl_no: 1,
            insurance_no: '3100123456',
            days_paid: 29,
            total_wages: 76200,
            employee_contribution_deducted: 150,
            average_daily_wages: 2627.59,
            continues_within_insurance_ceiling: 'No',
          }),
        ]);
        const other = await esi().run(
          ESI.SUMMARY,
          COMPANY,
          page({ ...april, establishment_id: 'OTHER' } as never),
        );
        expect(other.total).toBe(0);
        const job = await exports.start(
          ME,
          await esi().exportRequest(
            ESI.CONTRIBUTION_REGISTER,
            ME,
            ReportExportFormat.PDF,
            aprilEsi,
          ),
        );
        expect(job).toMatchObject({ status: ReportExportJobStatus.COMPLETED, row_count: 1 });
      });

      it('monthly return: zero day reasons and last working day; overrides', async () => {
        const ret = await esi().run(ESI.MONTHLY_RETURN, COMPANY, page(aprilEsi as never));
        expect(
          ret.list.map((r) => [
            r.employee_number,
            r.ip_number,
            r.pay_days,
            r.total_monthly_wages,
            r.reason_for_zero_working_days,
            r.last_working_day,
          ]),
        ).toEqual([
          ['87881', '3100123456', 29, 76200, '', null],
          ['87885', '', null, 15000, 'Left Service', '2026-04-15'],
        ]);
        const overrides = await esi().run(
          ESI.OVERRIDES,
          COMPANY,
          page({
            pay_group_ids: PAY_GROUP,
            financial_year: '2026-2027',
            establishment_id: EST,
          } as never),
        );
        expect(overrides.list).toEqual([
          expect.objectContaining({
            employee_number: '87881',
            monthly_gross_salary: 76200,
            employee_regular_esi: 150,
            employer_regular_esi: 650,
            employee_esi_override: 111,
            employer_esi_override: 222,
            override_month: 'Apr 2026',
            comment: 'done',
          }),
        ]);
        expect(await esi().filterOptions(COMPANY)).toMatchObject({
          esiEstablishments: [{ id: EST, label: EST, pay_group_ids: [PAY_GROUP] }],
        });
      });
    });

    describe('GCC statutory contributions', () => {
      const gcc = () => new GccStatutoryReportService(db);

      beforeAll(async () => {
        await db.query(
          `UPDATE "${schema}".user_payroll SET dews_covered = TRUE WHERE user_id = $1`,
          [KISHORE],
        );
        await db.query(
          `UPDATE "${schema}".payroll_employee_calculations
           SET component_breakup = component_breakup || $2::jsonb
           WHERE employee_id = $1 AND payroll_month = 4 AND gross_earnings = 76200`,
          [
            KISHORE,
            JSON.stringify([
              {
                component_code: 'DEWS_EMPLOYER',
                component_name: 'DEWS Employer',
                amount: 2900,
                section_name: null,
              },
              {
                component_code: 'SI_EMPLOYEE',
                component_name: 'Social Insurance Employee',
                amount: 700,
                section_name: null,
              },
            ]),
          ],
        );
        await insert('payroll_statutory_filing_detail', {
          organization_id: COMPANY,
          payroll_pay_group_id: PAY_GROUP,
          filing_type: 'DEWS',
          establishment_id: 'DIFC-001',
        });
        for (const [photo_id_type, id_number] of [
          ['Emirates ID', '784-1994-1234567-1'],
          ['Passport', 'P1234567'],
        ])
          await insert('employee_identity_document', {
            user_id: KISHORE,
            company_id: COMPANY,
            photo_id_type,
            id_number,
          });
        await insert('payroll_contribution_setting', {
          organization_id: COMPANY,
          payroll_pay_group_id: PAY_GROUP,
          contribution_type: 'SOCIAL_INSURANCE',
          is_enabled: true,
          contribution_rate: '5',
          employer_rate: '12.5',
          wage_base_component: 'BASIC',
          wage_limit_amount: '40000',
        });
      });

      it('DEWS contribution: DIFC upload fields and the shares of Basic', async () => {
        const result = await gcc().run(GCC.DEWS_CONTRIBUTION, COMPANY, page(april));
        expect(result.list).toEqual([
          expect.objectContaining({
            employer_id: 'DIFC-001',
            member_type: '1',
            contribution_due_date: '2026-04-01',
            title: 'Mr',
            first_name: 'Kishore',
            sur_name: 'Kumar',
            employee_id: '87881',
            national_id_number_1: '784-1994-1234567-1',
            national_id_number_2: 'P1234567',
            employer_contribution_amount: 2900,
            employee_contribution_amount: 0,
            employer_contribution_percent: 5.8,
            payroll_name: 'Reports Group',
          }),
        ]);
      });

      it('monthly social insurance: payslip lines, else the setting rates', async () => {
        const result = await gcc().run(GCC.MONTHLY_CONTRIBUTION, COMPANY, page(april));
        expect(result.list).toEqual([
          // Payslip line for the employee share; 12.5% of Basic capped at 40000.
          expect.objectContaining({
            employee_number: '87881',
            insurance_number: '784-1994-1234567-1',
            employee_share: 700,
            employer_share: 5000,
          }),
          expect.objectContaining({
            employee_number: '87885',
            employee_share: 750,
            employer_share: 1875,
          }),
        ]);
        expect(result.summary).toEqual({ employee_share: 1450, employer_share: 6875 });
      });
    });

    describe('Loan reports', () => {
      const loans = () => new LoanReportService(db);
      const nov = { date_preset: 'CUSTOM', from_date: '2026-11-01', to_date: '2026-11-30' };

      beforeAll(async () => {
        const rows = [
          [KISHORE, COMPANY, 'TX-1', 10000, 'WITHDRAWAL', '2026-03-05T06:00:00Z', 'DD-1'],
          [KISHORE, COMPANY, 'TX-2', 5000, 'withdrawal', '2026-11-10T06:00:00Z', null],
          [KISHORE, COMPANY, 'TX-3', 12000, 'REPAYMENT', '2026-11-20T06:00:00Z', null],
          [RAJ, COMPANY, 'TX-4', 2000, 'WITHDRAWAL', '2026-11-15T06:00:00Z', null],
          [OTHER_EMPLOYEE, OTHER_COMPANY, 'TX-5', 9000, 'WITHDRAWAL', '2026-11-15T06:00:00Z', null],
        ] as const;
        for (const [
          user_id,
          company_id,
          transaction_id,
          amount,
          transaction_type,
          created_at,
          drawdown_number,
        ] of rows)
          await insert('loan', {
            user_id,
            company_id,
            transaction_id,
            amount,
            transaction_type,
            created_at,
            drawdown_number,
          });
        await db.query(
          `UPDATE "${schema}".payroll_employee_calculations
           SET calculation_json = calculation_json || '{"loan_recovery": 1500}'::jsonb
           WHERE employee_id = $1 AND payroll_month = 4 AND gross_earnings = 76200`,
          [KISHORE],
        );
      });

      it('loan request and status: loans released in the range, repayments oldest first', async () => {
        const requests = await loans().run(LOAN.REQUESTS, COMPANY, page(nov as never));
        expect(requests.list).toEqual([
          expect.objectContaining({
            employee_number: '87881',
            loan_amount: 5000,
            loan_category: 'Salary Advance',
            requested_on: '2026-11-10',
            requested_by: 'Kishore Kumar',
            status: 'Disbursed',
          }),
          expect.objectContaining({ employee_number: '87883', loan_amount: 2000 }),
        ]);
        expect(requests.summary).toEqual({ loan_amount: 7000 });
        const status = await loans().run(
          LOAN.STATUS,
          COMPANY,
          page({ ...nov, from_date: '2026-03-01' } as never),
        );
        // The 12000 repayment closes the March loan, then covers 2000 of November's.
        expect(
          status.list.map((r) => [
            r.employee_number,
            r.loan_released_on,
            r.status,
            r.total_outstanding_amount,
          ]),
        ).toEqual([
          ['87881', '2026-03-05', 'Closed', 0],
          ['87881', '2026-11-10', 'Active', 3000],
          ['87883', '2026-11-15', 'Active', 2000],
        ]);
        expect(status.summary).toEqual({ loan_amount: 17000, total_outstanding_amount: 5000 });
        expect(
          (
            await loans().run(
              LOAN.REQUESTS,
              COMPANY,
              page({ ...nov, loan_categories: 'PERSONAL' } as never),
            )
          ).total,
        ).toBe(0);
      });

      it('monthly EMI and outstanding loans', async () => {
        const emi = await loans().run(LOAN.MONTHLY_EMI, COMPANY, page(april));
        expect(emi.list).toEqual([
          expect.objectContaining({
            employee_number: '87881',
            payroll_type: 'Regular',
            loan_amount: 10000,
            loan_released_date: '2026-03-05',
            emi_payment_mode: 'Payroll',
            emi_principle_amount: 1500,
            emi_interest_amount: 0,
            total_emi_amount: 1500,
          }),
        ]);
        const outstanding = await loans().run(LOAN.OUTSTANDING, COMPANY, page());
        expect(
          outstanding.list.map((r) => [
            r.employee_number,
            r.total_repaid_amount,
            r.total_outstanding_amount,
          ]),
        ).toEqual([
          ['87881', 2000, 3000],
          ['87883', 0, 2000],
        ]);
        expect(outstanding.summary).toEqual({ loan_amount: 7000, total_outstanding_amount: 5000 });
        expect(await loans().filterOptions(COMPANY)).toMatchObject({
          loanCategories: [{ id: 'SALARY_ADVANCE', label: 'Salary Advance' }],
        });
      });
    });

    describe('Full and final settlement report', () => {
      const fnf = () => new FullFinalSettlementReportService(db);

      beforeAll(async () => {
        await db.query(
          `UPDATE "${schema}".employee_exit_request
           SET reason = 'Higher studies', additional_notes = 'Moving abroad', resignation_notice_date = '2026-03-16',
             ok_to_rehire = TRUE, discussion_summary = 'Good performer'
           WHERE employee_id = $1`,
          [MAHESH],
        );
        await insert('ff_settlement_review', {
          company_id: COMPANY,
          employee_id: MAHESH,
          reviewer_id: KISHORE,
          created_by: KISHORE,
          source_payroll_run_id: APRIL_RUN,
          code: 'FNF-1',
          last_working_day: '2026-04-15',
          status: 'FINALIZED',
          snapshot: {
            mode: 'WITH_PAYROLL',
            finalized_on: '2026-04-20T10:00:00Z',
            base_calculation: { attendance: { payable_days: 15, lop_days: 2 } },
            lines: [
              {
                key: 'salary',
                label: 'Salary',
                category: 'SALARY',
                direction: 'CREDIT',
                amount: 50000,
              },
              {
                key: 'encash',
                label: 'Leave encashment',
                category: 'LEAVE',
                direction: 'CREDIT',
                amount: '2000',
              },
              {
                key: 'notice',
                label: 'Notice recovery',
                category: 'NOTICE',
                direction: 'DEBIT',
                amount: 7000,
              },
            ],
            sections: {
              LEAVE: {
                values: {
                  selections: [
                    { key: 'encash:1', value: 3 },
                    { key: 'other', value: 9 },
                  ],
                },
                source: { final_lop: 1 },
              },
            },
          },
        });
        await insert('ff_settlement_review', {
          company_id: COMPANY,
          employee_id: RAJ,
          reviewer_id: KISHORE,
          created_by: KISHORE,
          source_payroll_run_id: APRIL_RUN,
          code: 'FNF-2',
          last_working_day: '2026-05-02',
          status: 'IN_REVIEW',
          snapshot: { lines: [{ key: 'notice', direction: 'DEBIT', amount: 4000 }] },
        });
      });

      it('settlements in the range with exit details, days and the net paid or recovered', async () => {
        const april = {
          pay_group_ids: PAY_GROUP,
          date_preset: 'CUSTOM',
          from_date: '2026-04-01',
          to_date: '2026-05-31',
        };
        const result = await fnf().run(FNF.EMPLOYEE_SETTLEMENT, COMPANY, page(april as never));
        expect(result.list).toEqual([
          expect.objectContaining({
            employee_number: '87885',
            exit_type: 'Resignation',
            exit_reason: 'Higher studies',
            exit_note: 'Moving abroad',
            exit_notice_date: '2026-03-16',
            last_working_day: '2026-04-15',
            ok_to_rehire: 'Yes',
            comments: 'Good performer',
            pay_days: 15,
            lop_days: 1,
            leave_encashment_days: 3,
            net_amount: 45000,
            net_recovery: 0,
            exit_status: 'Exited',
            settlement_status: 'Finalized',
            settlement_date: '2026-04-20',
            pay_action: 'With Payroll',
          }),
          expect.objectContaining({
            employee_number: '87883',
            net_amount: 0,
            net_recovery: 4000,
            settlement_status: 'In Review',
            settlement_date: null,
          }),
        ]);
        expect(result.summary).toEqual({ net_amount: 45000, net_recovery: 4000 });
        await expect(
          fnf().run(
            FNF.EMPLOYEE_SETTLEMENT,
            COMPANY,
            page({ ...april, pay_group_ids: undefined } as never),
          ),
        ).rejects.toThrow('Please select Pay Group and click run');
      });
    });

    describe('Professional tax and LWF reports', () => {
      const pt = () => new ProfessionalTaxReportService(db);
      const lwf = () => new LwfReportService(db);
      const march = { ...april, month: PayrollMonth.MAR };

      beforeAll(async () => {
        await insert('payroll_contribution_setting', {
          organization_id: COMPANY,
          payroll_pay_group_id: PAY_GROUP,
          contribution_type: 'PT',
          is_enabled: true,
          type_settings: { state: 'Tamil Nadu', establishment_id: 'PT-TN-01' },
        });
        await db.query(
          `UPDATE "${schema}".user_payroll SET pt_state = 'Maharashtra', pt_establishment_id = 'ft9845'
           WHERE user_id = $1`,
          [MAHESH],
        );
        await db.query(
          `UPDATE "${schema}".payroll_employee_calculations
           SET calculation_json = jsonb_set(calculation_json, '{taxAndStat,effective}',
             (calculation_json #> '{taxAndStat,effective}') || '{"lwfEmployee": 12, "lwfEmployer": 36}'::jsonb)
           WHERE employee_id = $1 AND payroll_month = 4 AND gross_earnings = 76200`,
          [KISHORE],
        );
        await insert('payroll_run_input', {
          payroll_run_input_code: 'PAY_INPUT_PT1',
          organization_id: COMPANY,
          pay_group_id: PAY_GROUP,
          section: 'PT_OVERRIDE',
          payroll_run_id: APRIL_RUN,
          employee_id: KISHORE,
          run_start_date: '2026-04-01',
          run_end_date: '2026-06-30',
          pay_period: 'MONTHLY',
          amount: 300,
          comment: 'done',
          status: 'ACTIVE',
          details: { regular_employee_amount: 200 },
        });
      });

      it('PT monthly statement by state and establishment, and the overrides', async () => {
        const statement = await pt().run(PT.MONTHLY_STATEMENT, COMPANY, page(april));
        expect(statement.list).toEqual([
          expect.objectContaining({
            employee_number: '87881',
            payroll_type: 'Regular',
            pt_gross: 76200,
            tax_amount: 200,
            state: 'Tamil Nadu',
            establishment_id: 'PT-TN-01',
          }),
        ]);
        expect(
          (
            await pt().run(
              PT.MONTHLY_STATEMENT,
              COMPANY,
              page({ ...april, states: 'Maharashtra' } as never),
            )
          ).total,
        ).toBe(0);
        const overrides = await pt().run(
          PT.OVERRIDES,
          COMPANY,
          page({ pay_group_ids: PAY_GROUP, financial_year: '2026-2027' } as never),
        );
        expect(overrides.list).toEqual([
          expect.objectContaining({
            employee_number: '87881',
            gross_salary: 76200,
            monthly_regular_pt: 200,
            pt_override: 300,
            override_range: 'Apr 2026 - Jun 2026',
            comment: 'done',
          }),
        ]);
      });

      it('PT state wise: per state and establishment with totals and the Form 5 link', async () => {
        const result = await pt().run(PT.STATE_WISE, COMPANY, page(march));
        expect(result.list).toEqual([
          {
            state: 'Maharashtra',
            establishment_id: 'ft9845',
            total_employees: 1,
            total_gross_amount: 30000,
            total_tax_amount: 200,
            actions: `pt-monthly-statement?pay_group_ids=${PAY_GROUP}&year=2026&month=MAR&states=Maharashtra&establishment_id=ft9845`,
          },
          expect.objectContaining({
            state: 'Tamil Nadu',
            establishment_id: 'PT-TN-01',
            total_gross_amount: 70000,
          }),
        ]);
        expect(result.summary).toEqual({
          total_employees: 2,
          total_gross_amount: 100000,
          total_tax_amount: 400,
        });
        const options = await pt().filterOptions(COMPANY);
        expect(options).toMatchObject({
          ptStates: expect.arrayContaining([expect.objectContaining({ id: 'Maharashtra' })]),
          ptEstablishments: expect.arrayContaining([expect.objectContaining({ id: 'PT-TN-01' })]),
        });
      });

      it('LWF: the form list of a state and the month’s form', async () => {
        const forms = await lwf().forms(COMPANY, {
          pay_group_ids: PAY_GROUP,
          year: '2026',
          states: 'Delhi',
        } as never);
        expect(forms.list).toEqual([
          {
            year: '2026',
            month: 'APR',
            label: 'LWF contribution form for the month of April',
            filters: { pay_group_ids: PAY_GROUP, year: '2026', states: 'Delhi', month: 'APR' },
          },
        ]);
        const form = await lwf().run(
          LwfReportType.CONTRIBUTION_FORM,
          COMPANY,
          page(forms.list[0].filters as never),
        );
        expect(form.list).toEqual([
          expect.objectContaining({
            month: 'Apr 2026',
            employee_number: '87881',
            state: 'Delhi',
            gross_wages: 76200,
            employee_contribution: 12,
            employer_contribution: 36,
            total_contribution: 48,
          }),
        ]);
        await expect(
          lwf().run(
            LwfReportType.CONTRIBUTION_FORM,
            COMPANY,
            page({ pay_group_ids: PAY_GROUP, year: '2026' } as never),
          ),
        ).rejects.toThrow('Please select State and click run to view the report');
        const job = await exports.start(
          ME,
          await lwf().exportRequest(
            LwfReportType.CONTRIBUTION_FORM,
            ME,
            ReportExportFormat.PDF,
            forms.list[0].filters,
          ),
        );
        expect(job).toMatchObject({ status: ReportExportJobStatus.COMPLETED, row_count: 1 });
      });
    });
  },
);
