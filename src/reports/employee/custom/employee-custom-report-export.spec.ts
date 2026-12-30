import { Logger } from '@nestjs/common';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeDatabase, type FakeDatabase } from '../../platform/fake-database.testspec';
import { sheetName } from '../../platform/report-export.service';
import { findReport } from '../../platform/report-provider.registry';
import { ReportSavedViewService } from '../../platform/report-saved-view.service';
import { EmployeeReportService } from '../employee-report.service.js';
import {
  EmployeeCustomReportExportService,
  customReportId,
} from './employee-custom-report-export.service.js';
import { EmployeeCustomReportService, customReportType } from './employee-custom-report.service.js';

vi.mock('../../../database/entity-mapping', () => ({ allEntities: [], entityMapping: {} }));

const COMPANY = '22222222-2222-4222-8222-222222222222';
const user = (user_id: string, permissions: object = { EXPORT: true }, company_id = COMPANY) => ({
  company_id,
  user_id,
  user: {
    company_id,
    user_id,
    userRoles: [
      {
        role: {
          role_code: 'HR_MANAGER',
          status: 'active',
          company_id,
          permissions: { CORE_HR: permissions },
        },
      },
    ],
  } as never,
});
const OWNER = user('11111111-1111-4111-8111-111111111111');
const COLLEAGUE = user('99999999-9999-4999-8999-999999999999');
const OUTSIDER = user(
  '33333333-3333-4333-8333-333333333333',
  undefined,
  '44444444-4444-4444-8444-444444444444',
);

describe('custom reports on the report platform', () => {
  let db: FakeDatabase;
  let query: ReturnType<typeof vi.fn>;
  let reports: EmployeeCustomReportService;
  let provider: EmployeeReportService;

  beforeAll(() => Logger.overrideLogger(false));
  beforeEach(() => {
    db = fakeDatabase();
    query = vi.fn().mockResolvedValue([]);
    const dataSource = { query } as never;
    reports = new EmployeeCustomReportService(db as never, dataSource);
    const files = new EmployeeCustomReportExportService(reports, {} as never, dataSource);
    provider = new EmployeeReportService(dataSource, undefined, files);
  });

  const save = async (overrides: object = {}) =>
    (
      await reports.create(OWNER, {
        name: "People's list: Sales / HR",
        category: 'Employee info',
        columns: ['employee_id', 'department', 'full_name'],
        group_by: ['location'],
        ...overrides,
      } as never)
    ).employee_custom_report_id;
  const typeOf = async (overrides: object = {}) => customReportType(await save(overrides));

  it('recognises only its own report types', () => {
    const id = OWNER.user_id;
    expect(customReportId(`custom-${id}`)).toBe(id);
    for (const type of ['master', 'custom-', 'custom-1', `custom-${id}x`, `x-custom-${id}`])
      expect(customReportId(type)).toBeUndefined();
  });

  it('is found by people who may open it, and nobody else', async () => {
    const mine = await typeOf();
    const shared = await typeOf({ name: 'Shared', visibility: 'COMPANY' });
    await expect(findReport(provider, mine, OWNER)).resolves.toMatchObject({
      type: mine,
      title: "People's list: Sales / HR",
      formats: ['xlsx', 'pdf'],
    });
    await expect(findReport(provider, shared, COLLEAGUE)).resolves.toMatchObject({
      title: 'Shared',
    });
    for (const [type, who] of [
      [mine, COLLEAGUE],
      [shared, OUTSIDER],
    ] as const) {
      const missing = { status: 404 };
      await expect(findReport(provider, type, who)).rejects.toMatchObject(missing);
      await expect(provider.companyColumns(type, who)).rejects.toMatchObject(missing);
      await expect(provider.validateSelection(type, {}, [], who)).rejects.toMatchObject(missing);
      await expect(provider.exportRequest(type, who, 'xlsx', {})).rejects.toMatchObject(missing);
    }
    await expect(findReport(provider, 'master', OWNER)).resolves.toMatchObject({ type: 'master' });
    await expect(findReport(provider, 'nope', OWNER)).rejects.toMatchObject({ status: 404 });
  });

  it('lists the group-by fields first, then the report’s columns', async () => {
    const columns = await provider.companyColumns(await typeOf(), OWNER);
    expect(columns.map((c) => c.key)).toEqual([
      'location',
      'employee_id',
      'department',
      'full_name',
    ]);
    expect(columns[3]).toEqual({ key: 'full_name', label: 'Full name', kind: 'text' });
  });

  it('prepares every row for a file, with a safe file name', async () => {
    const type = await typeOf();
    const request = await provider.exportRequest(
      type,
      OWNER,
      'pdf',
      { status: 'ACTIVE', employment_type: 'INTERN' },
      ['full_name', 'department'],
    );
    expect(request).toMatchObject({
      module: 'EMPLOYEES',
      report_type: type,
      report_title: "People's list: Sales / HR",
      filename_base: 'people-s-list-sales-hr',
      filters: { status: 'ACTIVE', employment_type: 'INTERN' },
      columns: ['full_name', 'department'],
    });
    const other = await typeOf({ name: 'कर्मचारी' });
    await expect(provider.exportRequest(other, OWNER, 'xlsx', {})).resolves.toMatchObject({
      filename_base: 'custom-report',
    });
    await expect(provider.exportRequest(type, OWNER, 'txt', {})).rejects.toMatchObject({
      status: 400,
    });
  });

  it('refuses people whose role no longer covers employee reports', async () => {
    const type = await typeOf();
    const demoted = user(OWNER.user_id, {});
    await expect(provider.exportRequest(type, demoted, 'xlsx', {})).rejects.toMatchObject({
      status: 403,
    });
  });

  it('checks filters and columns before storing them', async () => {
    const type = await typeOf();
    await expect(
      provider.validateSelection(
        type,
        { department_id: '2,unassigned', joined_from: '2026-01-01', status: '' },
        ['full_name', 'location', 'full_name'],
        OWNER,
      ),
    ).resolves.toEqual({
      filters: { department_id: '2,unassigned', joined_from: '2026-01-01' },
      columns: ['full_name', 'location'],
    });
    for (const filters of [
      { page: 2 },
      { document_type_id: 1 },
      { status: 'GONE' },
      { status: { a: 1 } },
      { department_id: 'x' },
      { department_id: [2] },
      { joined_to: '2026-02-30' },
      { employment_type: 'BOSS' },
    ])
      await expect(
        provider.validateSelection(type, filters, [], OWNER),
        JSON.stringify(filters),
      ).rejects.toMatchObject({ status: 400 });
    await expect(provider.validateSelection(type, {}, ['salary'], OWNER)).rejects.toMatchObject({
      status: 400,
    });
  });

  it('leaves out chosen columns the report dropped, but never sends all of them instead', async () => {
    const id = await save({ group_by: [] });
    await reports.update(OWNER, id, { columns: ['employee_id', 'gender'] } as never);
    const run = (keys: string[]) =>
      provider.exportRequest(customReportType(id), OWNER, 'xlsx', {}, keys);
    expect((await run(['full_name', 'employee_id'])).columns).toEqual(['employee_id']);
    await expect(run(['full_name', 'department'])).rejects.toMatchObject({ status: 400 });
  });

  it('keeps saved views per person', async () => {
    const type = await typeOf({ visibility: 'COMPANY' });
    const views = new ReportSavedViewService(db as never);
    const dto = { report_type: type, name: 'Interns', filters: { employment_type: 'INTERN' } };
    await views.create(provider, COLLEAGUE, dto as never);
    const page = { report_type: type, page: 1, limit: 10 } as never;
    expect(await views.list(provider, COLLEAGUE, page)).toMatchObject({
      total: 1,
      list: [{ name: 'Interns', filters: { employment_type: 'INTERN' } }],
    });
    expect((await views.list(provider, OWNER, page)).total).toBe(0);
    await expect(views.create(provider, OUTSIDER, dto as never)).rejects.toMatchObject({
      status: 404,
    });
  });

  it('renames the report on its schedules', async () => {
    const id = await save();
    await reports.update(OWNER, id, { description: 'x' } as never);
    expect(query).not.toHaveBeenCalled();
    await reports.update(OWNER, id, { name: 'New name' } as never);
    expect(query).toHaveBeenCalledWith(expect.stringContaining('UPDATE report_schedules'), [
      'New name',
      COMPANY,
      `custom-${id}`,
      false, // private: only the author's own schedules learn the new name
      OWNER.user_id,
    ]);
    await reports.update(OWNER, id, { visibility: 'COMPANY' } as never);
    expect(query.mock.lastCall?.[1]).toEqual([
      'New name',
      COMPANY,
      `custom-${id}`,
      true,
      OWNER.user_id,
    ]);
  });
});

describe('sheetName', () => {
  it('makes any report name a valid Excel sheet name', () => {
    expect(sheetName("'People: [Sales]'")).toBe('People   Sales');
    expect(sheetName('x'.repeat(40))).toHaveLength(31);
    for (const name of ['???', "'", ' ', 'History']) expect(sheetName(name)).toBe('Report');
  });
});
