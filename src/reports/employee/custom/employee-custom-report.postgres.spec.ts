import * as fs from 'fs';
import * as path from 'path';
import { Logger } from '@nestjs/common';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import ExcelJS from 'exceljs';
import { DataSource } from 'typeorm';
import { applyAdditions } from '../../../../scripts/apply-initial-schema.cjs';
import { DatabaseService } from '../../../database/database.service';
import { CustomFieldEntity } from '../../../database/entities/custom-field.entity';
import { EmployeeCustomReportEntity } from '../../../database/entities/employee-custom-report.entity';
import { EmployeeReportShortcutEntity } from '../../../database/entities/employee-report-shortcut.entity';
import { ReportExportJobEntity } from '../../../database/entities/report-export-job.entity';
import { ReportSavedViewEntity } from '../../../database/entities/report-saved-view.entity';
import { ReportScheduleEntity } from '../../../database/entities/report-schedule.entity';
import { ReportScheduleRunEntity } from '../../../database/entities/report-schedule-run.entity';
import { UserEntity } from '../../../database/entities/user.entity';
import { PdfService } from '../../../common/pdf/pdf.service';
import { XlsxService } from '../../../common/xlsx/xlsx.service';
import { ReportExportService } from '../../platform/report-export.service';
import { ReportProviderRegistry } from '../../platform/report-provider.registry';
import { ReportSavedViewService } from '../../platform/report-saved-view.service';
import { ReportScheduleRunnerService } from '../../platform/report-schedule-runner.service';
import { ReportScheduleService } from '../../platform/report-schedule.service';
import { ReportService } from '../../report.service';
import { EmployeeReportService } from '../employee-report.service.js';
import { EmployeeReportShortcutService } from '../shortcuts/employee-report-shortcut.service.js';
import {
  CustomReportMatch,
  CustomReportOperator as Op,
  type CustomReportConditionDTO,
} from './dto/employee-custom-report.dto.js';
import { CUSTOM_REPORT_FIELDS } from './employee-custom-report.fields.js';
import { EmployeeCustomReportExportService } from './employee-custom-report-export.service.js';
import { EmployeeCustomReportService } from './employee-custom-report.service.js';

vi.mock('../../../database/entity-mapping', () => ({ allEntities: [], entityMapping: {} }));

/**
 * Runs custom employee reports against a real PostgreSQL schema built from all
 * entities by the additive deployment script. Opt-in:
 * REPORTING_POSTGRES_TESTS=1 REPORTING_TEST_DATABASE_URL=postgres://.../<name containing "test">
 */
const COMPANY = '22222222-2222-4222-8222-222222222222';
const OTHER_COMPANY = '44444444-4444-4444-8444-444444444444';
const LEGAL_ENTITY = '77777777-7777-4777-8777-777777777777';
const SHIFT = '88888888-8888-4888-8888-888888888888';
const WEEKLY_OFF = '88888888-8888-4888-8888-888888888889';
const PROBATION = '88888888-8888-4888-8888-888888888890';
const policy = (n: number) => `99999999-8888-4888-8888-88888888889${n}`;
const [EXPENSE, NOTICE, CALENDAR, TRACKING, PENALTY] = [1, 2, 3, 4, 5].map(policy);
const person = (n: number) => `11111111-1111-4111-8111-11111111111${n}`;
const [HR, MANAGER, ASHA, BINU, OUTSIDER] = [1, 2, 3, 4, 5].map(person);

const viewer = (
  user_id: string,
  role_code: string,
  company_id = COMPANY,
  permissions: object = {},
) => ({
  company_id,
  user_id,
  user: {
    company_id,
    userRoles: [
      {
        role: {
          role_code,
          status: 'active',
          company_id,
          permissions: { CORE_HR: { EXPORT: true }, ...permissions },
        },
      },
    ],
  } as never,
});
const AS_HR = viewer(HR, 'HR_MANAGER');
const AS_PAYROLL = viewer(HR, 'ADMIN', COMPANY, { PAYROLL: { VIEW_PAYROLL_STATUS: true } });
const AS_MANAGER = viewer(MANAGER, 'REPORTING_MANAGER');
const AS_OUTSIDER = viewer(OUTSIDER, 'HR_MANAGER', OTHER_COMPANY);

describe.skipIf(process.env.REPORTING_POSTGRES_TESTS !== '1')(
  'employee custom reports on PostgreSQL',
  () => {
    let setup: DataSource;
    let db: DataSource;
    let reports: EmployeeCustomReportService;
    let databaseService: DatabaseService;
    const schema = `employee_custom_reports_test_${process.pid}`;

    const insert = async (table: string, row: Record<string, unknown>) => {
      const keys = Object.keys(row);
      await db.query(
        `INSERT INTO "${schema}"."${table}" (${keys.map((k) => `"${k}"`).join(', ')})
         VALUES (${keys.map((_, i) => `$${i + 1}`).join(', ')})`,
        Object.values(row),
      );
    };

    const preview = (extra: object = {}, as = AS_HR) =>
      reports.preview(as, { columns: ['employee_id'], page: 1, limit: 50, ...extra } as never);
    /** Employee ids matching one condition, in name order. */
    const matching = async (field: string, operator: Op, value?: unknown) => {
      const conditions: CustomReportConditionDTO[] = [{ field, operator, value }];
      return (await preview({ conditions })).list.map((row) => row.employee_id);
    };

    beforeAll(async () => {
      Logger.overrideLogger(false);
      const url = process.env.REPORTING_TEST_DATABASE_URL;
      if (!url || !new URL(url).pathname.includes('test'))
        throw new Error('Explicit test database URL required');

      // Entities are imported one by one: their relations are circular.
      const dir = path.join(__dirname, '../../../database/entities');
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
        registered_company_name: 'Acme Pvt Ltd',
        entity_type: 'PRIVATE',
        created_by: 'test',
      });
      await insert('business_units', {
        id: 1,
        name: 'North',
        company_id: COMPANY,
        legal_entity_id: LEGAL_ENTITY,
      });
      for (const [id, name] of [
        [3, 'HR'],
        [4, 'Sales'],
      ])
        await insert('departments', { id, name, company_id: COMPANY, business_unit_id: 1 });
      await insert('hrms_address', { id: 2, title: 'HQ', city: 'Pune', company_id: COMPANY });
      await insert('shift_templates', {
        shift_id: SHIFT,
        company_id: COMPANY,
        shift_code: 'S1',
        name: 'General',
        start_time: '09:00',
        end_time: '18:00',
      });
      await insert('weekly_off', {
        weekly_off_id: WEEKLY_OFF,
        company_id: COMPANY,
        name: 'Sat Sun',
        weekly_off_config: '{}',
      });
      await insert('onboarding_probation_policy', {
        onboarding_probation_policy_id: PROBATION,
        company_id: COMPANY,
        policy_name: 'One month',
        probation_period_duration: 1,
        probation_period_duration_unit: 'MONTHS',
        max_probation_duration_including_extensions: 3,
      });

      await insert('company_leave_plans', {
        company_leave_plan_id: 7,
        plan_name: 'Standard leave',
        company_id: COMPANY,
      });
      await insert('expense_policies', {
        expense_policy_id: EXPENSE,
        company_id: COMPANY,
        expense_policy_code: 'EP1',
        policy_name: 'Field staff',
        base_currency: 'INR',
      });
      await insert('notice_period_policy', {
        notice_period_policy_id: NOTICE,
        company_id: COMPANY,
        notice_period_title: 'Two months',
        description: 'Two months',
        duration: 2,
        duration_unit: 'MONTHS',
      });
      await insert('holiday_calendars', {
        holiday_calendar_id: CALENDAR,
        holiday_calendar_code: 'HC1',
        calendar_name: 'Maharashtra',
        company_id: COMPANY,
      });
      await insert('attendance_timetracking_policy', {
        attendance_timetrackingpolicicy_id: TRACKING,
        company_id: COMPANY,
        policy_name: 'Office',
      });
      await insert('penalization_policies', {
        id: PENALTY,
        company_id: COMPANY,
        policy_name: 'Late marks',
      });

      const people = [
        [HR, COMPANY, 'E1', 'Hema', 'Rao', 'ACTIVE', 3, null, '2020-01-01'],
        [MANAGER, COMPANY, 'E2', 'Mohan', '', 'ACTIVE', 4, HR, '2021-05-10'],
        [ASHA, COMPANY, 'E3', 'Asha', '100%_Rao', 'PROBATION', 4, MANAGER, '2026-01-31'],
        [BINU, COMPANY, 'E4', 'Binu', 'Das', 'INACTIVE', null, HR, '2024-02-29'],
        [OUTSIDER, OTHER_COMPANY, 'E1', 'Other', 'Tenant', 'ACTIVE', null, null, '2020-01-01'],
      ] as const;
      for (const [user_id, company_id, emp_id, first_name, last_name, status, dep] of people) {
        await insert('user', {
          user_id,
          company_id,
          emp_id,
          email: `${first_name.toLowerCase()}@test.local`,
          active_status: status,
        });
        await insert('user_info', { user_id, first_name, last_name });
        await insert('job_details', { user_id, department_id: dep });
      }
      for (const [user_id, , , , , , , manager, joined] of people)
        await db.query(
          `UPDATE job_details SET reporting_manager_user_id = $2, date_of_joining = $3 WHERE user_id = $1`,
          [user_id, manager, joined],
        );
      await db.query(
        `UPDATE user_info SET gender = 'F', dob = '1995-02-08T00:00:00.000Z', marital_status = 'MARRIED',
           blood_group = 'O+', personal_email = ' asha@home.test ' WHERE user_id = $1`,
        [ASHA],
      );
      await db.query(`UPDATE user_info SET dob = 'unknown' WHERE user_id = $1`, [BINU]);
      await db.query(
        `UPDATE job_details SET work_location_id = 2, legal_entity_id = $2, business_unit_id = 1,
           employment_type = 'PERMANENT', employment_time_type = 'FULLTIME' WHERE user_id = $1`,
        [ASHA, LEGAL_ENTITY],
      );
      await insert('user_onboarding', {
        user_id: ASHA,
        shift_id: SHIFT,
        weekly_off_id: WEEKLY_OFF,
        onboarding_probation_policy_id: PROBATION,
        attendance_capture_scheme: 'WEB_CHECKIN',
        company_leave_plan_id: 7,
        expense_policy_id: EXPENSE,
        notice_period_policy_id: NOTICE,
        company_holiday_calendar_id: CALENDAR,
        attendance_timetracking_policy_id: TRACKING,
        penalization_policy_id: PENALTY,
        overtime: 'STANDARD_OT',
        payroll_time_source: 'ATTENDANCE',
      });
      await insert('hrms_address', { id: 10, user_id: ASHA, city: 'Mumbai', is_default: true });
      await insert('hrms_address', { id: 11, user_id: ASHA, city: 'Nashik', is_default: false });
      for (const [display_code, status, last_working_day, created_at] of [
        ['X1', 'APPROVED', '2026-06-30', '2026-01-01'],
        ['X2', 'WITHDRAWN', '2026-09-30', '2026-02-01'],
      ])
        await insert('employee_exit_request', {
          display_code,
          employee_id: BINU,
          status,
          last_working_day,
          created_at,
          initiation_reason: 'EMPLOYEE_RESIGNATION',
          reason: 'Higher studies',
          additional_notes: `Request ${display_code}`,
          resignation_notice_date: '2026-05-01',
          ok_to_rehire: display_code === 'X1',
          serving_notice_period: true,
        });

      const entityMap = {
        CustomFieldEntity,
        EmployeeCustomReportEntity,
        EmployeeReportShortcutEntity,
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
      reports = new EmployeeCustomReportService(databaseService, db);
    }, 300_000);

    afterAll(async () => {
      if (db?.isInitialized) await db.destroy();
      if (setup?.isInitialized) {
        await setup.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);
        await setup.destroy();
      }
    }, 60_000);

    it('reads every field, one row per employee', async () => {
      const columns = CUSTOM_REPORT_FIELDS.map((field) => field.key);
      const result = await preview({ columns });
      expect(result).toMatchObject({ total: 4, pages: 1 });
      expect(result.list.map((row) => row.employee_id)).toEqual(['E3', 'E4', 'E1', 'E2']);
      expect(result.list[0]).toEqual({
        ...Object.fromEntries(columns.map((key) => [key, null])),
        user_id: ASHA,
        employee_id: 'E3',
        full_name: 'Asha 100%_Rao',
        first_name: 'Asha',
        last_name: '100%_Rao',
        profile_picture: 'Not uploaded',
        gender: 'Female',
        date_of_birth: '1995-02-08',
        blood_group: 'O+',
        marital_status: 'Married',
        status: 'Probation',
        department: 'Sales',
        business_unit: 'North',
        location: 'HQ, Pune',
        legal_entity: 'Acme Pvt Ltd',
        manager: 'Mohan',
        manager_email: 'mohan@test.local',
        l2_manager: 'Hema Rao',
        l2_manager_email: 'hema@test.local',
        worker_type: 'Permanent',
        time_type: 'Full time',
        date_of_joining: '2026-01-31',
        // 31 Jan + 1 month, overflowing like HRMS does.
        probation_end: '2026-03-03',
        work_email: 'asha@test.local',
        personal_email: 'asha@home.test',
        city: 'Mumbai',
        shift: 'General',
        weekly_off: 'Sat Sun',
        capture_scheme: 'Web checkin',
        tracking_policy: 'Office',
        penalization_policy: 'Late marks',
        overtime: 'Standard overtime',
        payroll_time_source: 'Attendance',
        leave_plan: 'Standard leave',
        holiday_calendar: 'Maharashtra',
        probation_policy: 'One month',
        notice_period: 'Two months',
        expense_policy: 'Field staff',
      });
      // The withdrawn request doesn't count, and text that isn't a date is empty.
      expect(result.list[1]).toMatchObject({
        last_working_day: '2026-06-30',
        exit_status: 'Approved',
        exit_type: 'Resignation',
        exit_reason: 'Higher studies',
        exit_notes: 'Request X1',
        resignation_date: '2026-05-01',
        preferred_last_working_day: null,
        serving_notice: 'Yes',
        ok_to_rehire: 'Yes',
        l2_manager: null,
        date_of_birth: null,
        department: null,
      });
    });

    it('shows ID documents, with full numbers only for payroll access', async () => {
      const document = (user_id: string, photo_id_type: string, extra: object) =>
        insert('employee_identity_document', {
          user_id,
          company_id: COMPANY,
          photo_id_type,
          ...extra,
        });
      await document(ASHA, 'PAN Card', {
        id_number: 'ABCDE1234F',
        name_on_card: 'Asha R',
        dob: '1995-02-08',
        parent_spouse_name: 'R Rao',
      });
      await document(ASHA, 'AADHAAR', { id_number: '1234 5678 9012' });
      await document(ASHA, 'PASSPORT', {
        id_number: 'P1234567',
        nationality: 'Indian',
        date_of_issue: '2020-01-01',
        date_of_expiry: '2030-01-01',
      });
      await document(BINU, 'PAN', { id_number: '123' });
      await document(HR, 'PAN', { id_number: 'OLDPAN1234', deleted_at: '2026-01-01' });
      await document(MANAGER, 'PAN', { id_number: 'NOTAPP1234', status: 'not_applicable' });

      const columns = [
        'pan_number',
        'aadhaar_number',
        'passport_number',
        'pan_name',
        'pan_dob',
        'pan_parent_name',
        'passport_nationality',
        'passport_issued',
        'passport_expires',
      ];
      const rows = async (as: object) => (await preview({ columns }, as as typeof AS_HR)).list;
      const [asha, binu, hr, manager] = await rows(AS_HR);
      expect(asha).toEqual({
        user_id: ASHA,
        pan_number: 'XXXXXX234F',
        aadhaar_number: 'XXXXXXXX9012',
        passport_number: 'XXXXX567',
        pan_name: 'Asha R',
        pan_dob: '1995-02-08',
        pan_parent_name: 'R Rao',
        passport_nationality: 'Indian',
        passport_issued: '2020-01-01',
        passport_expires: '2030-01-01',
      });
      // Too short to mask by its last characters.
      expect(binu.pan_number).toBe('XXX');
      expect([hr.pan_number, manager.pan_number]).toEqual([null, null]);

      const [full] = await rows(AS_PAYROLL);
      expect([full.pan_number, full.aadhaar_number, full.passport_number]).toEqual([
        'ABCDE1234F',
        '123456789012',
        'P1234567',
      ]);
      expect((await rows({ ...AS_PAYROLL, is_emailed: true }))[0].pan_number).toBe('XXXXXX234F');
      // Searching for hidden digits finds nothing.
      const search = { columns: ['pan_number'], search: 'ABCDE' };
      expect((await preview(search)).total).toBe(0);
      expect((await preview(search, AS_PAYROLL)).total).toBe(1);
      expect(await matching('pan_number', Op.EMPTY)).toEqual(['E1', 'E2']);
      await db.query('DELETE FROM employee_identity_document');
    });

    it('reads the company’s custom fields of every type', async () => {
      const types = {
        1: 'text',
        2: 'number',
        3: 'date',
        4: 'select',
        5: 'multi_select',
        6: 'boolean',
      };
      for (const [id, data_type] of Object.entries(types))
        await insert('custom_field', {
          custom_field_id: Number(id),
          field_code: `F${id}`,
          entity: 'employee',
          name: `Field ${id}`,
          data_type,
          company_id: COMPANY,
        });
      await insert('custom_field', {
        custom_field_id: 7,
        field_code: 'F7',
        entity: 'employee',
        name: 'Not ours',
        data_type: 'text',
        company_id: OTHER_COMPANY,
      });
      const value = (field_id: number, stored: unknown, entity_id = ASHA, extra: object = {}) =>
        insert('custom_field_value', {
          value_code: `V${field_id}-${Math.random()}`,
          field_id,
          entity_id,
          value_json: JSON.stringify(stored),
          ...extra,
        });
      await value(1, ' Locker "7" ');
      await value(2, 12.5);
      await value(3, '2026-03-04');
      await value(4, 'Large');
      await value(4, 'Small', BINU);
      await value(5, ['Hindi', 'English']);
      await value(6, false);
      await value(1, 'deleted', BINU, { deleted_at: '2026-01-01' });
      await insert('custom_field_value', {
        value_code: 'V-null',
        field_id: 6,
        entity_id: BINU,
        value_json: null,
      });
      await insert('custom_field_value', {
        value_code: 'V-blank',
        field_id: 5,
        entity_id: BINU,
        value_json: '',
      });

      const columns = [1, 2, 3, 4, 5, 6].map((id) => `custom_field_${id}`);
      const [asha, binu] = (await preview({ columns })).list;
      expect(columns.map((key) => asha[key])).toEqual([
        'Locker "7"',
        '12.5',
        '2026-03-04',
        'Large',
        'Hindi, English',
        'No',
      ]);
      expect(columns.map((key) => binu[key])).toEqual([null, null, null, 'Small', null, null]);
      expect(await matching('custom_field_4', Op.ANY_OF, ['Large'])).toEqual(['E3']);
      expect(await matching('custom_field_3', Op.ON_OR_AFTER, '2026-01-01')).toEqual(['E3']);
      await expect(preview({ columns: ['custom_field_7'] })).rejects.toMatchObject({ status: 400 });
      const fields = await reports.fields(AS_HR);
      expect(fields.filter((f) => f.group === 'Custom fields' && f.has_data)).toHaveLength(6);
      await db.query('DELETE FROM custom_field');
    });

    it('applies every operator, counting blanks as not matching a value', async () => {
      expect(await matching('full_name', Op.CONTAINS, 'RAO')).toEqual(['E3', 'E1']);
      expect(await matching('full_name', Op.CONTAINS, '%_')).toEqual(['E3']);
      expect(await matching('last_name', Op.NOT_CONTAINS, 'rao')).toEqual(['E4', 'E2']);
      expect(await matching('first_name', Op.IS, 'hema')).toEqual(['E1']);
      expect(await matching('last_name', Op.IS_NOT, 'das')).toEqual(['E3', 'E1', 'E2']);
      expect(await matching('department', Op.ANY_OF, ['HR', 'Sales'])).toEqual(['E3', 'E1', 'E2']);
      expect(await matching('department', Op.NONE_OF, ['Sales'])).toEqual(['E4', 'E1']);
      expect(await matching('department', Op.EMPTY)).toEqual(['E4']);
      expect(await matching('department', Op.NOT_EMPTY)).toEqual(['E3', 'E1', 'E2']);
      expect(await matching('date_of_joining', Op.ON_OR_AFTER, '2024-02-29')).toEqual(['E3', 'E4']);
      expect(await matching('date_of_joining', Op.ON_OR_BEFORE, '2020-01-01')).toEqual(['E1']);
      expect(
        await matching('date_of_joining', Op.BETWEEN, { from: '2021-05-10', to: '2024-02-29' }),
      ).toEqual(['E4', 'E2']);
    });

    it('combines conditions with all or any, and pages in a stable order', async () => {
      const conditions = [
        { field: 'department', operator: Op.ANY_OF, value: ['Sales'] },
        { field: 'status', operator: Op.ANY_OF, value: ['Inactive', 'Probation'] },
      ];
      expect((await preview({ conditions })).total).toBe(1);
      const any = { conditions, match: CustomReportMatch.ANY };
      expect((await preview(any)).total).toBe(3);
      const second = await preview({ ...any, page: 2, limit: 2 });
      expect(second).toMatchObject({ total: 3, pages: 2, list: [{ employee_id: 'E2' }] });
      const grouped = await preview({ group_by: ['department'] });
      expect(grouped.list.map((row) => row.department)).toEqual(['HR', 'Sales', 'Sales', null]);
    });

    it('combines conditions with a formula, blanks included', async () => {
      const conditions = [
        { field: 'department', operator: Op.ANY_OF, value: ['Sales'] },
        { field: 'status', operator: Op.ANY_OF, value: ['Probation'] },
        { field: 'department', operator: Op.EMPTY },
      ];
      const ids = async (formula: string) =>
        (await preview({ conditions, formula })).list.map((row) => row.employee_id);
      // Binu has no department, so condition 1 is unknown for them, not false.
      expect(await ids('(1 AND 2) OR 3')).toEqual(['E3', 'E4']);
      expect(await ids('1 AND (2 OR 3)')).toEqual(['E3']);
      expect(await ids('1 OR 2 AND 3')).toEqual(['E3', 'E2']);
      expect(await ids('1 OR 2 OR 3')).toEqual(['E3', 'E4', 'E2']);

      const saved = await reports.create(AS_HR, {
        name: 'Formula',
        category: 'Employee info',
        columns: ['employee_id'],
        conditions,
        formula: '1 and 2 or 3',
      });
      expect(saved.formula).toBe('(1 AND 2) OR 3');
      const id = saved.employee_custom_report_id;
      const run = async () => (await reports.run(AS_HR, id, { page: 1, limit: 9 } as never)).total;
      expect(await run()).toBe(2);
      expect((await reports.update(AS_HR, id, { formula: null })).formula).toBeNull();
      expect(await run()).toBe(0);
      await db.query('DELETE FROM employee_custom_reports');
    });

    it('keeps favourites and recent reports per user, also when clicked twice at once', async () => {
      const shortcuts = new EmployeeReportShortcutService(databaseService, reports);
      await Promise.all([
        shortcuts.setFavourite(AS_HR, 'birthday-report', true),
        shortcuts.markUsed(AS_HR, 'birthday-report'),
        shortcuts.markUsed(AS_HR, 'birthday-report'),
      ]);
      await shortcuts.setFavourite(AS_HR, 'work-type', true);
      await shortcuts.markUsed(AS_HR, 'all-employees');
      const list = async (as: typeof AS_HR, extra: object = {}) =>
        (await shortcuts.list(as, { page: 1, limit: 10, ...extra } as never)).list;
      expect(await list(AS_HR)).toEqual([
        { report_key: 'all-employees', is_favourite: false, last_used_at: expect.any(Date) },
        { report_key: 'birthday-report', is_favourite: true, last_used_at: expect.any(Date) },
        { report_key: 'work-type', is_favourite: true, last_used_at: null },
      ]);
      expect(await list(AS_HR, { is_favourite: true, search: 'work' })).toHaveLength(1);
      expect(await list(AS_MANAGER)).toEqual([]);
    });

    it('never shows employees outside the viewer’s company or scope', async () => {
      const columns = ['full_name'];
      const names = async (as: typeof AS_HR) =>
        (await preview({ columns }, as)).list.map((row) => row.full_name);
      expect(await names(AS_OUTSIDER)).toEqual(['Other Tenant']);
      expect(await names(AS_MANAGER)).toEqual(['Asha 100%_Rao']);

      const values = await reports.fieldValues(AS_MANAGER, 'department', {
        page: 1,
        limit: 10,
      } as never);
      expect(values).toMatchObject({ total: 1, list: [{ value: 'Sales', count: 1 }] });
      const fields = await reports.fields(AS_OUTSIDER);
      expect(fields.filter((field) => field.has_data).map((field) => field.key)).not.toContain(
        'department',
      );
    });

    it('lists field values with counts, search and pages', async () => {
      const values = (extra: object) =>
        reports.fieldValues(AS_HR, 'department', { page: 1, limit: 10, ...extra } as never);
      expect((await values({})).list).toEqual([
        { value: 'HR', count: 1 },
        { value: 'Sales', count: 2 },
      ]);
      expect((await values({ search: 'sal' })).total).toBe(1);
      expect(await values({ page: 2, limit: 1 })).toMatchObject({
        total: 2,
        pages: 2,
        list: [{ value: 'Sales' }],
      });
    });

    it('saves, shares, runs with filters and deletes a report', async () => {
      const saved = await reports.create(AS_HR, {
        name: 'Joiners',
        category: 'Employee info',
        columns: ['employee_id', 'date_of_joining'],
        conditions: [{ field: 'full_name', operator: Op.NOT_EMPTY }],
      });
      expect(saved.employee_custom_report_code).toMatch(/^EMPRPT/);
      const id = saved.employee_custom_report_id;
      await expect(reports.get(AS_MANAGER, id)).rejects.toMatchObject({ status: 404 });

      await reports.update(AS_HR, id, { visibility: 'COMPANY' as never });
      const run = async (as: typeof AS_HR, extra: object = {}) =>
        (await reports.run(as, id, { page: 1, limit: 50, ...extra } as never)).list.map(
          (row) => row.employee_id,
        );
      expect(await run(AS_HR)).toEqual(['E3', 'E4', 'E1', 'E2']);
      expect(await run(AS_MANAGER)).toEqual(['E3']);
      await expect(run(AS_OUTSIDER)).rejects.toMatchObject({ status: 404 });
      expect(await run(AS_HR, { status: 'INACTIVE' })).toEqual(['E4']);
      expect(await run(AS_HR, { department_id: '3,unassigned' })).toEqual(['E4', 'E1']);
      expect(await run(AS_HR, { employment_type: 'PERMANENT' })).toEqual(['E3']);
      expect(await run(AS_HR, { joined_from: '2021-05-10', joined_to: '2024-02-29' })).toEqual([
        'E4',
        'E2',
      ]);
      expect(await run(AS_HR, { search: '2026-01' })).toEqual(['E3']);

      const listed = await reports.list(AS_MANAGER, {
        page: 1,
        limit: 10,
        search: 'join',
      } as never);
      expect(listed).toMatchObject({ total: 1, list: [{ name: 'Joiners', is_owner: false }] });
      await reports.remove(AS_HR, id);
      await expect(reports.get(AS_HR, id)).rejects.toMatchObject({ status: 404 });
      const [row] = await db.query('SELECT deleted_at FROM employee_custom_reports');
      expect(row.deleted_at).toBeInstanceOf(Date);
    });

    it('downloads, schedules and emails a report with the right rows', async () => {
      const files = new ReportExportService(
        databaseService,
        new ReportService(new XlsxService(), new PdfService()),
        { sendPushNotification: async () => ({ status: 'sent' }) } as never,
      );
      const registry = new ReportProviderRegistry();
      const custom = new EmployeeCustomReportExportService(reports, files, db);
      const provider = new EmployeeReportService(db, registry, custom);
      provider.onModuleInit();
      const views = new ReportSavedViewService(databaseService);
      const schedules = new ReportScheduleService(databaseService, views);
      const sendMail = vi.fn().mockResolvedValue({});
      const runner = new ReportScheduleRunnerService(databaseService, registry, files, schedules, {
        sendMail,
      } as never);
      const cells = async (content: Uint8Array) => {
        const book = new ExcelJS.Workbook();
        await book.xlsx.load(Buffer.from(content) as never);
        return book.worksheets[0]
          .getSheetValues()
          .slice(1)
          .map((row) => (row as unknown[]).slice(1));
      };

      const saved = await reports.create(AS_HR, {
        name: "Sam's list",
        category: 'Employee info',
        visibility: 'COMPANY' as never,
        columns: ['employee_id', 'full_name', 'date_of_joining'],
        group_by: ['department'],
      });
      const id = saved.employee_custom_report_id;
      const type = `custom-${id}`;

      // A download now: grouped order, group field first, blanks last.
      const now = await custom.file(AS_HR, id, 'xlsx', { status: 'ACTIVE,PROBATION' });
      expect(await cells(now.buffer)).toEqual([
        ['Department', 'Employee ID', 'Full name', 'Date of joining'],
        ['HR', 'E1', 'Hema Rao', '2020-01-01'],
        ['Sales', 'E3', 'Asha 100%_Rao', '2026-01-31'],
        ['Sales', 'E2', 'Mohan', '2021-05-10'],
      ]);
      expect((await custom.file(AS_HR, id, 'pdf', {})).buffer.subarray(0, 5).toString()).toBe(
        '%PDF-',
      );
      const none = await custom.file(AS_HR, id, 'xlsx', { status: 'SUSPENDED' });
      expect(none.row_count).toBe(0);

      // A background export, by someone who only sees their own team.
      const request = await provider.exportRequest(type, AS_MANAGER, 'xlsx', {}, ['full_name']);
      const job = await files.start(AS_MANAGER, request);
      expect(job).toMatchObject({ report_title: "Sam's list", status: 'COMPLETED', row_count: 1 });
      const file = await files.download('EMPLOYEES', AS_MANAGER, job.report_export_job_id);
      expect(await cells(file.content)).toEqual([['Full name'], ['Asha 100%_Rao']]);

      // A schedule of the shared report runs with its owner's access, not the author's.
      await insert('roles', {
        id: 50,
        role_code: 'REPORTING_MANAGER',
        name: 'Manager',
        company_id: COMPANY,
        status: 'active',
        permissions: JSON.stringify({ CORE_HR: { EXPORT: true } }),
      });
      await insert('user_roles', { user_id: MANAGER, role_id: 50 });
      const schedule = await schedules.create(provider, AS_MANAGER, {
        report_type: type,
        name: 'Daily team list',
        frequency: 'DAILY',
        run_time: '09:00',
        time_zone: 'Asia/Kolkata',
        recipient_user_ids: [HR],
        email_subject: 'Team',
        filters: { employment_type: 'PERMANENT' },
      } as never);
      await reports.update(AS_HR, id, { name: 'Team list' });
      const mine = { report_schedule_id: schedule.report_schedule_id };
      const stored = () => db.getRepository(ReportScheduleEntity).findOneByOrFail(mine);
      const runNow = async () => {
        await db.getRepository(ReportScheduleEntity).update(mine, { next_run_at: new Date(0) });
        await runner.tick();
        return stored();
      };
      expect(await stored()).toMatchObject({ report_title: 'Team list' });
      expect(await runNow()).toMatchObject({ status: 'ACTIVE', last_run_status: 'SENT' });
      expect(sendMail).toHaveBeenCalledTimes(1);
      const [message] = sendMail.mock.calls[0];
      expect(message.text).toContain('Attached is the Team list (1 record)');
      expect((await cells(message.attachments[0].content))[1]).toEqual([
        'Sales',
        'E3',
        'Asha 100%_Rao',
        '2026-01-31',
      ]);

      // Made private again: nothing is sent, and the schedule stops.
      await reports.update(AS_HR, id, { visibility: 'PRIVATE' as never, name: 'Secret plan' });
      expect(await runNow()).toMatchObject({
        status: 'PAUSED',
        last_run_status: 'FAILED',
        report_title: 'Team list', // the new name is private too
      });
      expect(sendMail).toHaveBeenCalledTimes(1);
      await reports.remove(AS_HR, id);
      await db.query('DELETE FROM employee_custom_reports WHERE employee_custom_report_id = $1', [
        id,
      ]);
    });

    it('lets the database manage timestamps and defaults for direct SQL', async () => {
      const [row] = await db.query(
        `INSERT INTO employee_custom_reports
           (employee_custom_report_code, company_id, user_id, name, category, columns)
         VALUES ('EMPRPT_T', $1, $2, 'Direct', 'Employee info', '["employee_id"]') RETURNING *`,
        [COMPANY, HR],
      );
      expect(row).toMatchObject({
        description: '',
        visibility: 'PRIVATE',
        match_mode: 'ALL',
        conditions: [],
        group_by: [],
        deleted_at: null,
      });
      expect(row.created_at).toBeInstanceOf(Date);
      // TypeORM returns [rows, affectedCount] for UPDATE ... RETURNING.
      const [[updated]] = await db.query(
        `UPDATE employee_custom_reports SET name = 'Renamed'
         WHERE employee_custom_report_id = $1 RETURNING created_at, updated_at`,
        [row.employee_custom_report_id],
      );
      expect(updated.updated_at.getTime()).toBeGreaterThan(row.updated_at.getTime());
      expect(updated.created_at.getTime()).toBe(row.created_at.getTime());

      const [shortcut] = await db.query(
        `INSERT INTO employee_report_shortcuts
           (employee_report_shortcut_code, company_id, user_id, report_key)
         VALUES ('EMPSHORT_T', $1, $2, 'direct') RETURNING *`,
        [COMPANY, HR],
      );
      expect(shortcut).toMatchObject({ is_favourite: false, last_used_at: null, deleted_at: null });
      const [[changed]] = await db.query(
        `UPDATE employee_report_shortcuts SET is_favourite = TRUE
         WHERE employee_report_shortcut_id = $1 RETURNING created_at, updated_at`,
        [shortcut.employee_report_shortcut_id],
      );
      expect(changed.updated_at.getTime()).toBeGreaterThan(shortcut.updated_at.getTime());
      expect(changed.created_at.getTime()).toBe(shortcut.created_at.getTime());
    });

    it('leaves out deleted policies', async () => {
      const columns = ['probation_policy', 'probation_end', 'leave_plan', 'shift'];
      const asha = async () => (await preview({ columns })).list.find((r) => r.user_id === ASHA);
      const set = (value: string) =>
        db.query(`UPDATE onboarding_probation_policy SET deleted_at = ${value}`);
      await set('now()');
      expect(await asha()).toMatchObject({
        probation_policy: null,
        probation_end: null,
        leave_plan: 'Standard leave',
        shift: 'General',
      });
      await set('NULL');
      expect((await asha())?.probation_policy).toBe('One month');
    });
  },
);
