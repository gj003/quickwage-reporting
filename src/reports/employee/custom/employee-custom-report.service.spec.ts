import { Logger, ValidationPipe, type Type } from '@nestjs/common';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeDatabase, type FakeDatabase } from '../../platform/fake-database.testspec';
import {
  CreateEmployeeCustomReportDTO,
  CustomReportMatch,
  CustomReportOperator as Op,
  CustomReportVisibility,
  EmployeeCustomReportListRequestDTO,
  PreviewEmployeeCustomReportDTO,
  RunEmployeeCustomReportDTO,
  UpdateEmployeeCustomReportDTO,
} from './dto/employee-custom-report.dto.js';
import { CUSTOM_REPORT_FIELDS } from './employee-custom-report.fields.js';
import { EmployeeCustomReportService } from './employee-custom-report.service.js';

vi.mock('../../../database/entity-mapping', () => ({ allEntities: [], entityMapping: {} }));

const TABLE = 'EmployeeCustomReportEntity';
const COMPANY = '22222222-2222-4222-8222-222222222222';
const user = (user_id: string, company_id = COMPANY, permissions: object = { EXPORT: true }) => ({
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
  '44444444-4444-4444-8444-444444444444',
);

describe('EmployeeCustomReportService', () => {
  let db: FakeDatabase;
  let query: ReturnType<typeof vi.fn>;
  let service: EmployeeCustomReportService;

  beforeAll(() => Logger.overrideLogger(false));
  beforeEach(() => {
    db = fakeDatabase();
    query = vi.fn(async (sql: string) =>
      sql.includes(' AS total') ? [{ total: 1 }] : [{ user_id: 'u1', employee_id: 'E1' }],
    );
    service = new EmployeeCustomReportService(db as never, { query } as never);
  });

  const create = (overrides: object = {}, owner = OWNER) =>
    service.create(owner, {
      name: 'Sales contacts',
      category: 'Employee info',
      columns: ['employee_id', 'full_name'],
      ...overrides,
    } as CreateEmployeeCustomReportDTO);
  const page = (extra: object = {}) => ({ page: 1, limit: 10, ...extra }) as never;

  it('saves a report for the token’s user, private by default', async () => {
    const saved = await create({ name: '  Sales contacts ' });
    expect(saved).toMatchObject({
      name: 'Sales contacts',
      description: '',
      visibility: CustomReportVisibility.PRIVATE,
      match: CustomReportMatch.ALL,
      conditions: [],
      group_by: [],
      is_owner: true,
    });
    expect(db.tables[TABLE][0]).toMatchObject({
      company_id: OWNER.company_id,
      user_id: OWNER.user_id,
    });
  });

  it('does not save an invalid definition', async () => {
    await expect(create({ columns: ['password'] })).rejects.toMatchObject({ status: 400 });
    expect(db.create).not.toHaveBeenCalled();
  });

  it('keeps names unique per owner, ignoring case', async () => {
    const first = await create();
    await expect(create({ name: 'SALES CONTACTS' })).rejects.toMatchObject({ status: 409 });
    await expect(create({}, COLLEAGUE)).resolves.toBeDefined();
    const second = await create({ name: 'Other' });
    await expect(
      service.update(OWNER, second.employee_custom_report_id, { name: 'sales contacts' }),
    ).rejects.toMatchObject({ status: 409 });
    await expect(
      service.update(OWNER, first.employee_custom_report_id, { name: 'Sales Contacts' }),
    ).resolves.toMatchObject({ name: 'Sales Contacts' });
  });

  it('hides private reports from colleagues, and every report from other companies', async () => {
    const mine = (await create()).employee_custom_report_id;
    const shared = (await create({ name: 'Shared', visibility: 'COMPANY' }))
      .employee_custom_report_id;

    await expect(service.get(COLLEAGUE, mine)).rejects.toMatchObject({ status: 404 });
    await expect(service.run(COLLEAGUE, mine, page())).rejects.toMatchObject({ status: 404 });
    await expect(service.update(COLLEAGUE, mine, {})).rejects.toMatchObject({ status: 404 });
    await expect(service.get(COLLEAGUE, shared)).resolves.toMatchObject({ is_owner: false });
    for (const id of [mine, shared])
      await expect(service.get(OUTSIDER, id)).rejects.toMatchObject({ status: 404 });
  });

  it('lets only the owner change or delete a shared report', async () => {
    const id = (await create({ visibility: 'COMPANY' })).employee_custom_report_id;
    await expect(service.update(COLLEAGUE, id, { name: 'Mine' })).rejects.toMatchObject({
      status: 403,
    });
    await expect(service.remove(COLLEAGUE, id)).rejects.toMatchObject({ status: 403 });

    await service.remove(OWNER, id);
    expect(db.tables[TABLE][0].deleted_at).toBeInstanceOf(Date);
    await expect(service.get(OWNER, id)).rejects.toMatchObject({ status: 404 });
  });

  it('updates only what was sent and re-checks the whole definition', async () => {
    const id = (await create({ description: 'Old', group_by: ['department'] }))
      .employee_custom_report_id;
    const conditions = [{ field: 'department', operator: Op.ANY_OF, value: ['Sales'] }];
    const updated = await service.update(OWNER, id, {
      conditions,
      description: '',
      match: CustomReportMatch.ANY,
    });
    expect(updated).toMatchObject({
      name: 'Sales contacts',
      description: '',
      columns: ['employee_id', 'full_name'],
      group_by: ['department'],
      match: CustomReportMatch.ANY,
      conditions,
    });
    await expect(service.update(OWNER, id, { group_by: ['full_name'] })).rejects.toMatchObject({
      status: 400,
    });
    await expect(
      service.update(OWNER, id, { conditions: [], group_by: [] }),
    ).resolves.toMatchObject({ conditions: [], group_by: [] });
  });

  it('changes conditions of a report with a formula only together with the formula', async () => {
    const conditions = [
      { field: 'department', operator: Op.EMPTY },
      { field: 'mobile', operator: Op.EMPTY },
    ];
    const id = (await create({ conditions, formula: '1 or 2' })).employee_custom_report_id;
    const update = (dto: object) => service.update(OWNER, id, dto as UpdateEmployeeCustomReportDTO);
    for (const dto of [
      { conditions: [...conditions].reverse() },
      { match: CustomReportMatch.ANY },
      { formula: '1 AND 3' },
    ])
      await expect(update(dto)).rejects.toMatchObject({ status: 400 });
    await expect(update({ name: 'Renamed' })).resolves.toMatchObject({ formula: '1 OR 2' });
    await expect(update({ conditions, formula: '2 and 1' })).resolves.toMatchObject({
      formula: '2 AND 1',
    });
    await expect(update({ conditions: [], formula: null })).resolves.toMatchObject({
      formula: null,
      conditions: [],
    });
  });

  it('lists own and shared reports with search, filters and pages', async () => {
    await create({ name: 'B mine' });
    await create({ name: 'A shared', visibility: 'COMPANY', category: 'Logins' }, COLLEAGUE);
    await create({ name: 'C hidden' }, COLLEAGUE);
    await create({ name: 'D elsewhere', visibility: 'COMPANY' }, OUTSIDER);

    const names = async (extra: object = {}) =>
      (await service.list(OWNER, page(extra))).list.map((report) => report.name);
    expect(await names()).toEqual(['A shared', 'B mine']);
    expect(await names({ search: 'MINE' })).toEqual(['B mine']);
    expect(await names({ search: '%' })).toEqual([]);
    expect(await names({ category: 'Logins' })).toEqual(['A shared']);
    expect(await names({ visibility: 'PRIVATE' })).toEqual(['B mine']);
    expect(await names({ visibility: 'COMPANY' })).toEqual(['A shared']);
    expect(await service.list(OWNER, page({ page: 2, limit: 1 }))).toMatchObject({
      total: 2,
      pages: 2,
      list: [{ name: 'B mine' }],
    });
  });

  it('runs with the viewer’s company and scope, whoever owns the report', async () => {
    const id = (await create({ visibility: 'COMPANY' })).employee_custom_report_id;
    const result = await service.run(COLLEAGUE, id, page({ department_id: '3' }));
    expect(result).toEqual({
      list: [{ user_id: 'u1', employee_id: 'E1' }],
      total: 1,
      page: 1,
      limit: 10,
      pages: 1,
    });
    const [sql, params] = query.mock.calls[0];
    // No status filter unless one is given: the report's conditions decide.
    expect(sql).not.toContain('u.active_status = ANY');
    expect(params).toEqual([COMPANY, [3], 10, 0]);
  });

  it('rejects invalid run filters', async () => {
    const id = (await create()).employee_custom_report_id;
    for (const bad of [
      { status: 'GONE' },
      { department_id: 'x' },
      { employment_type: 'BOSS' },
      { joined_from: '2026-02-30' },
      { joined_from: '0000-01-01' },
      { department_id: '3000000000' },
    ])
      await expect(service.run(OWNER, id, page(bad))).rejects.toMatchObject({ status: 400 });
    expect(query).not.toHaveBeenCalled();
  });

  it('refuses to run without the report permission', async () => {
    const stranger = user(OWNER.user_id, COMPANY, {});
    await expect(async () =>
      service.preview(stranger, page({ columns: ['employee_id'] })),
    ).rejects.toMatchObject({ status: 403 });
    await expect(service.fields(stranger)).rejects.toMatchObject({ status: 403 });
    expect(query).not.toHaveBeenCalled();
  });

  it('describes every field and whether it has data', async () => {
    query.mockResolvedValue([{ department: true }]);
    const fields = await service.fields(OWNER);
    expect(fields).toHaveLength(CUSTOM_REPORT_FIELDS.length);
    expect(fields.find((f) => f.key === 'department')).toEqual({
      key: 'department',
      label: 'Department',
      group: 'Job',
      type: 'choice',
      groupable: true,
      sensitive: false,
      presence_only: false,
      has_data: true,
    });
    expect(fields.find((f) => f.key === 'shift')?.has_data).toBe(false);
    expect(fields.find((f) => f.key === 'pan_number')).toMatchObject({
      sensitive: true,
      presence_only: true,
    });
    expect(JSON.stringify(fields).toLowerCase()).not.toContain('sql');
  });

  it('offers only the company’s own employee custom fields', async () => {
    const field = { name: 'Locker', dataType: 'text', isActive: true, is_sensitive: false };
    for (const row of [
      { ...field, customFieldId: 1, company_id: COMPANY, entity: 'employee' },
      { ...field, customFieldId: 2, company_id: OUTSIDER.company_id, entity: 'employee' },
      { ...field, customFieldId: 3, company_id: null, entity: 'candidate' },
    ])
      await db.create('CustomFieldEntity', row);
    const keys = (await service.fields(OWNER)).map((f) => f.key);
    expect(keys.filter((key) => key.startsWith('custom_field_'))).toEqual(['custom_field_1']);
    await expect(create({ columns: ['custom_field_2'] })).rejects.toMatchObject({ status: 400 });
    await expect(create({ columns: ['custom_field_1'] })).resolves.toMatchObject({
      columns: ['custom_field_1'],
    });
  });

  it('lists values of choice fields only', async () => {
    await expect(service.fieldValues(OWNER, 'full_name', page())).rejects.toMatchObject({
      status: 400,
    });
    await expect(service.fieldValues(OWNER, 'nope', page())).rejects.toMatchObject({ status: 400 });
    await expect(service.fieldValues(OWNER, 'department', page())).resolves.toMatchObject({
      total: 1,
    });
  });
});

describe('custom report request DTOs', () => {
  const pipe = new ValidationPipe({ transform: true, whitelist: true, forbidNonWhitelisted: true });
  const check = (metatype: Type<unknown>, value: object, type: 'body' | 'query' = 'body') =>
    pipe.transform(value, { type, metatype });
  const report = { name: 'R', category: 'Employee info', columns: ['employee_id'] };
  const rejected = { status: 400 };

  it('accepts a full report and rejects bad ones', async () => {
    const conditions = [{ field: 'department', operator: 'any_of', value: ['Sales'] }];
    await expect(
      check(CreateEmployeeCustomReportDTO, { ...report, conditions, group_by: ['department'] }),
    ).resolves.toMatchObject({ conditions });
    for (const bad of [
      { name: ' ' },
      { name: 'a\0' },
      { description: 'a\0' },
      { category: 'a\0' },
      { name: 'x'.repeat(81) },
      { description: 'x'.repeat(501) },
      { category: undefined },
      { visibility: 'PUBLIC' },
      { columns: [] },
      { columns: ['a', 'a'] },
      { columns: ['a"; --'] },
      { conditions: [{ field: 'department', operator: 'like' }] },
      { conditions: [{ field: 'department', operator: 'empty', sql: '1=1' }] },
      { conditions: Array(21).fill(conditions[0]) },
      { group_by: ['a', 'b', 'c'] },
      { user_id: OWNER.user_id },
      { company_id: COMPANY },
    ])
      await expect(
        check(CreateEmployeeCustomReportDTO, { ...report, ...bad }),
        JSON.stringify(bad).slice(0, 80),
      ).rejects.toMatchObject(rejected);
    await expect(check(UpdateEmployeeCustomReportDTO, { name: 'New' })).resolves.toEqual({
      name: 'New',
    });
  });

  it('pages previews and runs, up to 500 rows at a time', async () => {
    await expect(
      check(PreviewEmployeeCustomReportDTO, { columns: ['employee_id'] }),
    ).resolves.toMatchObject({ page: 1, limit: 10 });
    await expect(
      check(RunEmployeeCustomReportDTO, { limit: '500', page: '2' }, 'query'),
    ).resolves.toMatchObject({ page: 2, limit: 500 });
    for (const bad of [{ page: 0 }, { limit: 0 }, { limit: 501 }])
      await expect(
        check(PreviewEmployeeCustomReportDTO, { columns: ['employee_id'], ...bad }),
      ).rejects.toMatchObject(rejected);
    for (const dto of [RunEmployeeCustomReportDTO, EmployeeCustomReportListRequestDTO]) {
      await expect(check(dto, { limit: '501' }, 'query')).rejects.toMatchObject(rejected);
      for (const bad of [
        { page: '0' },
        { page: '1.5' },
        { page: '1e20' },
        { limit: '2.5' },
        { search: '\0' },
      ])
        await expect(check(dto, bad, 'query'), JSON.stringify(bad)).rejects.toMatchObject(rejected);
      await expect(check(dto, { nope: '1' }, 'query')).rejects.toMatchObject(rejected);
    }
  });
});
