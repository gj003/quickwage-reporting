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
import { AssetReportType, type AssetReportRequestDTO } from './dto/asset-report.dto';
import { AssetReportService } from './asset-report.service';

// entity-mapping require()s TS entity files, which Vitest cannot; entities are
// imported below instead.
vi.mock('../../database/entity-mapping', () => ({ allEntities: [], entityMapping: {} }));

/**
 * Runs every asset report's SQL against a real PostgreSQL schema built from
 * all entities. Opt-in:
 * REPORTING_POSTGRES_TESTS=1 REPORTING_TEST_DATABASE_URL=postgres://.../<name containing "test">
 */
const COMPANY = '22222222-2222-4222-8222-222222222222';
const OTHER_COMPANY = '44444444-4444-4444-8444-444444444444';
const SHIN = '11111111-1111-4111-8111-111111111111';
const NENE = '55555555-5555-4555-8555-555555555555';
const OTHER_EMPLOYEE = '33333333-3333-4333-8333-333333333333';
const CATEGORY = '88888888-8888-4888-8888-888888888881';
const OTHER_CATEGORY = '88888888-8888-4888-8888-888888888882';
const MONITOR = '99999999-9999-4999-8999-999999999991';
const OTHER_TYPE = '99999999-9999-4999-8999-999999999992';
const FAIR = '77777777-7777-4777-8777-777777777771';
const BROKEN = '66666666-6666-4666-8666-666666666661';
const ASSETS = {
  one: 'aaaaaaaa-0000-4000-8000-000000000001',
  two: 'aaaaaaaa-0000-4000-8000-000000000002',
  three: 'aaaaaaaa-0000-4000-8000-000000000003',
  four: 'aaaaaaaa-0000-4000-8000-000000000004',
  deleted: 'aaaaaaaa-0000-4000-8000-000000000005',
  other: 'aaaaaaaa-0000-4000-8000-000000000006',
};
const ASSIGNMENTS = {
  oneShin: 'bbbbbbbb-0000-4000-8000-000000000001',
  twoShin: 'bbbbbbbb-0000-4000-8000-000000000002',
  twoNene: 'bbbbbbbb-0000-4000-8000-000000000003',
};
const RECOVERIES = {
  one: 'cccccccc-0000-4000-8000-000000000001',
  two: 'cccccccc-0000-4000-8000-000000000002',
};
const SELECTED = { category_ids: CATEGORY, type_ids: MONITOR };
const LOCATION = 12;

const page = (extra: Partial<AssetReportRequestDTO> = {}) =>
  ({ page: 1, limit: 50, ...SELECTED, ...extra }) as AssetReportRequestDTO;

describe.skipIf(process.env.REPORTING_POSTGRES_TESTS !== '1')('asset reports on PostgreSQL', () => {
  let setup: DataSource;
  let db: DataSource;
  let reports: AssetReportService;
  let exports: ReportExportService;
  const notifications = { sendPushNotification: vi.fn().mockResolvedValue({ status: 'sent' }) };
  const schema = `asset_reports_test_${process.pid}`;
  const today = todayIn(reportTimeZone());
  const twoDaysAgo = shiftDate(today, { days: -2 });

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
    await insert('hrms_address', {
      id: LOCATION,
      title: 'Bahrain',
      address_type: 'COMPANY',
      company_id: COMPANY,
    });
    const legalEntity = '12121212-1212-4121-8121-121212121212';
    await insert('legal_entity', {
      legal_entity_id: legalEntity,
      organization_id: COMPANY,
      legal_entity_code: 'LE1',
      registered_company_name: 'Keka',
      entity_type: 'PRIVATE',
      created_by: 'test',
    });
    await insert('business_units', {
      id: 1,
      name: 'HQ',
      company_id: COMPANY,
      legal_entity_id: legalEntity,
    });
    await insert('departments', { id: 1, name: 'HR', company_id: COMPANY, business_unit_id: 1 });
    const people = [
      [SHIN, COMPANY, '1', 'Shin', 'Chan', true],
      [NENE, COMPANY, '2', 'Nene', 'Sakurada', false], // relieved: deactivated
      [OTHER_EMPLOYEE, OTHER_COMPANY, '1', 'Other', 'Tenant', true],
    ] as const;
    for (const [user_id, company_id, emp_id, first_name, last_name, isActive] of people) {
      await insert('user', {
        user_id,
        company_id,
        emp_id,
        email: `${first_name}@test.local`,
        isActive,
      });
      await insert('user_info', { user_id, first_name, last_name });
      await insert('job_details', { user_id, department_id: company_id === COMPANY ? 1 : null });
    }

    for (const [asset_category_id, company_id, category_name] of [
      [CATEGORY, COMPANY, 'TEST - Demo Equipment'],
      [OTHER_CATEGORY, OTHER_COMPANY, 'Other Tenant Equipment'],
    ] as const)
      await insert('asset_categories', { asset_category_id, company_id, category_name });
    for (const [asset_type_id, company_id, asset_category_id, type_name] of [
      [MONITOR, COMPANY, CATEGORY, 'TEST - Monitor'],
      [OTHER_TYPE, OTHER_COMPANY, OTHER_CATEGORY, 'Other Tenant Type'],
    ] as const)
      await insert('asset_types', { asset_type_id, company_id, asset_category_id, type_name });
    await insert('asset_type_attributes', {
      company_id: COMPANY,
      asset_type_id: MONITOR,
      attribute_name: 'Screen Size',
      field_type: 'text',
    });
    await insert('asset_conditions', {
      asset_condition_id: FAIR,
      company_id: COMPANY,
      condition_name: 'Fair',
    });
    await insert('asset_unavailable_reasons', {
      asset_unavailable_reason_id: BROKEN,
      company_id: COMPANY,
      reason_name: 'Under repair',
    });

    const asset = (asset_id: string, n: string, extra: Record<string, unknown> = {}) =>
      insert('assets', {
        asset_id,
        asset_display_id: `TEST-MON-26-${n}`,
        name: `TEST Monitor ${n}`,
        code: `CODE-${asset_id.slice(-4)}`,
        asset_type_id: MONITOR,
        location_id: String(LOCATION),
        condition_id: FAIR,
        company_id: COMPANY,
        ...extra,
      });
    await asset(ASSETS.one, '001');
    await asset(ASSETS.two, '002', { status: 'assigned' });
    await asset(ASSETS.three, '003', {
      warranty_expires_on: shiftDate(today, { days: 10 }),
      purchased_on: '2026-01-15',
      custom_fields_json: { 'Screen Size': '27 inch' },
    });
    await asset(ASSETS.four, '004', {
      status: 'unavailable',
      unavailable_reason_id: BROKEN,
      warranty_expires_on: '2025-01-01',
    });
    await asset(ASSETS.deleted, '005', { deleted_at: new Date().toISOString() });
    await asset(ASSETS.other, '999', {
      company_id: OTHER_COMPANY,
      asset_type_id: OTHER_TYPE,
      condition_id: null,
    });

    // 001 and 002 were with Shin and recovered today; 002 is now with Nene.
    for (const [asset_assignment_id, asset_id, user_id, status] of [
      [ASSIGNMENTS.oneShin, ASSETS.one, SHIN, 'unassigned'],
      [ASSIGNMENTS.twoShin, ASSETS.two, SHIN, 'unassigned'],
      [ASSIGNMENTS.twoNene, ASSETS.two, NENE, 'assigned'],
    ] as const)
      await insert('asset_assignments', {
        asset_assignment_id,
        asset_id,
        user_id,
        company_id: COMPANY,
        status,
        assigned_at: `${twoDaysAgo} 09:00:00`,
        ...(status === 'unassigned' ? { returned_at: `${today} 00:00:00` } : {}),
      });
    await insert('asset_acknowledgements', {
      company_id: COMPANY,
      asset_assignment_id: ASSIGNMENTS.twoNene,
      asset_id: ASSETS.two,
      employee_id: NENE,
      acknowledgement_status: 'pending',
    });
    for (const [asset_recovery_id, asset_id, asset_assignment_id, created_at] of [
      [RECOVERIES.one, ASSETS.one, ASSIGNMENTS.oneShin, '2026-01-01T10:00:00Z'],
      [RECOVERIES.two, ASSETS.two, ASSIGNMENTS.twoShin, '2026-01-01T11:00:00Z'],
    ] as const)
      await insert('asset_recoveries', {
        asset_recovery_id,
        asset_id,
        asset_assignment_id,
        company_id: COMPANY,
        recovered_by_employee_id: SHIN,
        recovered_on: today,
        resulting_condition_id: FAIR,
        created_at,
      });
    await insert('asset_damage_charges', {
      company_id: COMPANY,
      asset_id: ASSETS.two,
      asset_recovery_id: RECOVERIES.two,
      charged_employee_id: SHIN,
      amount: '1500.00',
      charge_date: today,
      collection_source: 'collect from payroll',
      damage_note: 'Display panel cracked',
    });

    reports = new AssetReportService(db);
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

  it('All Assets: the company’s assets with status, warranty, assignee and acknowledgement', async () => {
    const result = await reports.run(AssetReportType.ALL_ASSETS, COMPANY, page());
    expect(result.total).toBe(4);
    expect(result.list.map((row) => row.asset_id)).toEqual([
      'TEST-MON-26-001',
      'TEST-MON-26-002',
      'TEST-MON-26-003',
      'TEST-MON-26-004',
    ]);
    expect(result.list[0]).toMatchObject({
      asset_category: 'TEST - Demo Equipment',
      asset_type: 'TEST - Monitor',
      asset_location: 'Bahrain',
      asset_condition: 'Fair',
      asset_status: 'Available',
      warranty_expiry_status: 'Not Applicable',
      acknowledgement_status: 'Not Applicable',
      employee_name_if_assigned: '',
      employment_status: '',
      employee_department_if_assigned: 'Not Available',
      employee_sub_department_if_assigned: 'Not Available',
    });
    expect(result.list[1]).toMatchObject({
      asset_status: 'Assigned',
      acknowledgement_status: 'Pending',
      assigned_to_employee_number: '2',
      employee_name_if_assigned: 'Nene Sakurada',
      employee_user_id_if_assigned: NENE,
      employment_status: 'Relieved',
      employee_department_if_assigned: 'HR',
      date_of_asset_assignment: twoDaysAgo,
    });
    expect(result.list[2]).toMatchObject({
      purchased_on: '2026-01-15',
      warranty_expiry_status: 'Active',
      warranty_expires_on: shiftDate(today, { days: 10 }),
    });
    expect(result.list[3]).toMatchObject({
      asset_status: 'Not Available',
      reason_if_not_available: 'Under repair',
      warranty_expiry_status: 'Expired',
    });
  });

  it('All Assets: filters, search, column filters and pages', async () => {
    const ids = async (extra: Partial<AssetReportRequestDTO>) =>
      (await reports.run(AssetReportType.ALL_ASSETS, COMPANY, page(extra))).list.map(
        (r) => r.asset_id,
      );
    expect(await ids({ asset_status: 'ASSIGNED' })).toEqual(['TEST-MON-26-002']);
    expect(await ids({ asset_status: 'AVAILABLE,NOT_AVAILABLE' })).toHaveLength(3);
    expect(await ids({ employment_status: 'RELIEVED' })).toEqual(['TEST-MON-26-002']);
    expect(await ids({ employment_status: 'WORKING' })).toEqual([]);
    expect(await ids({ warranty_status: 'EXPIRED' })).toEqual(['TEST-MON-26-004']);
    expect(await ids({ warranty_preset: 'NEXT_30_DAYS' as never })).toEqual(['TEST-MON-26-003']);
    expect(await ids({ location_ids: String(LOCATION) })).toHaveLength(4);
    expect(await ids({ location_ids: '999' })).toEqual([]);
    expect(await ids({ search: 'sakurada' })).toEqual(['TEST-MON-26-002']);
    expect(await ids({ column_filters: { asset_id: '26-001' } })).toEqual(['TEST-MON-26-001']);
    expect(await ids({ column_filters: { asset_status: 'not avail' } })).toEqual([
      'TEST-MON-26-004',
    ]);
    expect(
      await ids({ column_filters: { employee_department_if_assigned: 'Not Available' } }),
    ).toHaveLength(3);
    expect(await ids({ column_filters: { purchased_on: 'Jan 2026' } })).toEqual([
      'TEST-MON-26-003',
    ]);
    expect(await ids({ type_ids: OTHER_TYPE })).toEqual([]); // other tenant's type

    const second = await reports.run(
      AssetReportType.ALL_ASSETS,
      COMPANY,
      page({ limit: 3, page: 2 }),
    );
    expect(second).toMatchObject({ total: 4, pages: 2, list: [{ asset_id: 'TEST-MON-26-004' }] });
  });

  it('All Assets in Each Asset Type: custom fields become columns and can be filtered', async () => {
    const result = await reports.run(
      AssetReportType.ALL_ASSETS_IN_EACH_ASSET_TYPE,
      COMPANY,
      page({ column_filters: { cf_screen_size: '27' } }),
    );
    expect(result.list).toEqual([
      expect.objectContaining({ asset_id: 'TEST-MON-26-003', cf_screen_size: '27 inch' }),
    ]);
    expect(result.list[0]).not.toHaveProperty('employment_status');
    const options = await reports.filterOptions(COMPANY);
    expect(options.types).toEqual([
      expect.objectContaining({
        id: MONITOR,
        category_id: CATEGORY,
        custom_fields: [{ key: 'cf_screen_size', label: 'Screen Size' }],
      }),
    ]);
    expect(options.locations).toEqual([{ id: String(LOCATION), label: 'Bahrain' }]);
  });

  it('Recovered Assets: recoveries in the range with the assignment and damage charge', async () => {
    const result = await reports.run(AssetReportType.RECOVERED_ASSETS, COMPANY, {
      page: 1,
      limit: 50,
      recovered_from: twoDaysAgo,
      recovered_to: today,
    } as AssetReportRequestDTO);
    expect(result.total).toBe(2);
    // Same day: the later recovery first.
    expect(result.list.map((r) => r.asset_id)).toEqual(['TEST-MON-26-002', 'TEST-MON-26-001']);
    expect(result.list[0]).toMatchObject({
      asset_location: 'Bahrain',
      assigned_to: 'Shin Chan',
      assigned_to_user_id: SHIN,
      assigned_employee_department: 'HR',
      assigned_on: twoDaysAgo,
      condition_during_assignment: 'Not Available',
      recovered_by: 'Shin Chan',
      recovered_on: today,
      condition_during_recovery: 'Fair',
      asset_damage_recovery_mode: 'Collect from payroll',
      asset_damage_charge: 1500,
      asset_damage_comment: 'Display panel cracked',
      damage_recovery_status: 'Not Available',
    });
    expect(result.list[1]).toMatchObject({
      asset_damage_recovery_mode: 'Not Available',
      asset_damage_charge: null,
    });
    // Last 7 days ends yesterday, so today's recoveries are not in it.
    const lastWeek = await reports.run(AssetReportType.RECOVERED_ASSETS, COMPANY, {
      page: 1,
      limit: 50,
      recovered_preset: 'LAST_7_DAYS',
    } as AssetReportRequestDTO);
    expect(lastWeek.total).toBe(0);
  });

  it('downloads Excel with custom-field headers, and Recovered Assets as PDF', async () => {
    const job = await exports.start(
      { company_id: COMPANY, user_id: SHIN },
      await reports.exportRequest(
        AssetReportType.ALL_ASSETS_IN_EACH_ASSET_TYPE,
        { company_id: COMPANY, user_id: SHIN },
        ReportExportFormat.XLSX,
        SELECTED,
      ),
    );
    expect(job.status).toBe(ReportExportJobStatus.COMPLETED);
    const file = await exports.download(
      'ASSETS',
      { company_id: COMPANY, user_id: SHIN },
      job.report_export_job_id,
    );
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load(file.content as never);
    const sheet = workbook.worksheets[0];
    const header = (sheet.getRow(1).values as unknown[]).filter(Boolean);
    expect(header.slice(0, 4)).toEqual([
      'Asset Id',
      'Asset Name',
      'Asset Description',
      'Asset Location',
    ]);
    expect(header.at(-1)).toBe('Screen Size');
    expect(sheet.rowCount).toBe(5);

    const pdf = await exports.start(
      { company_id: COMPANY, user_id: SHIN },
      await reports.exportRequest(
        AssetReportType.RECOVERED_ASSETS,
        { company_id: COMPANY, user_id: SHIN },
        ReportExportFormat.PDF,
        { recovered_from: twoDaysAgo, recovered_to: today },
      ),
    );
    expect(pdf).toMatchObject({ status: ReportExportJobStatus.COMPLETED, row_count: 2 });
  });
});
