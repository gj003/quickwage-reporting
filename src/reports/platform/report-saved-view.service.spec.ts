import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { Logger } from '@nestjs/common';
import { ExpenseReportType } from '../expense/dto/expense-report.dto';
import { ExpenseReportService } from '../expense/expense-report.service';
import { fakeDatabase, type FakeDatabase } from './fake-database.testspec';
import { ReportSavedViewService } from './report-saved-view.service';

vi.mock('../../database/entity-mapping', () => ({ allEntities: [], entityMapping: {} }));

const OWNER = {
  company_id: '22222222-2222-4222-8222-222222222222',
  user_id: '11111111-1111-4111-8111-111111111111',
};
const reports = new ExpenseReportService({} as never);
const TABLE = 'ReportSavedViewEntity';

describe('ReportSavedViewService', () => {
  let db: FakeDatabase;
  let service: ReportSavedViewService;

  beforeAll(() => Logger.overrideLogger(false));
  beforeEach(() => {
    db = fakeDatabase();
    service = new ReportSavedViewService(db as never);
  });

  const create = (overrides: Record<string, unknown> = {}, owner = OWNER) =>
    service.create(reports, owner, {
      report_type: ExpenseReportType.EXPENSE_CLAIMS,
      name: 'Paid claims',
      filters: { status: 'PAID' },
      columns: ['claim_number', 'total_amount'],
      ...overrides,
    } as never);

  it('saves a view with validated filters and columns for the token’s user', async () => {
    const view = await create({ is_default: true, show_column_filters: true });
    expect(view).toMatchObject({
      report_type: ExpenseReportType.EXPENSE_CLAIMS,
      name: 'Paid claims',
      filters: { status: 'PAID' },
      columns: ['claim_number', 'total_amount'],
      show_column_filters: true,
      is_default: true,
    });
    expect(db.tables[TABLE][0]).toMatchObject({ ...OWNER, module: 'EXPENSE' });
    expect(db.tables[TABLE][0].created_at).toBeInstanceOf(Date); // set by the database layer
  });

  it('rejects filters or columns the report does not have', async () => {
    await expect(create({ filters: { currency: 'INR' } })).rejects.toMatchObject({ status: 400 });
    await expect(create({ columns: ['bank_account'] })).rejects.toMatchObject({ status: 400 });
    expect(db.create).not.toHaveBeenCalled();
  });

  it('keeps view names unique per user and report (case-insensitive)', async () => {
    await create();
    await expect(create({ name: 'PAID CLAIMS' })).rejects.toMatchObject({ status: 409 });
    await expect(
      create({
        name: 'Paid claims',
        report_type: ExpenseReportType.EXPENSE_CLAIM_BREAKUP,
        columns: [],
      }),
    ).resolves.toBeDefined();
    await expect(
      create({}, { ...OWNER, user_id: '99999999-9999-4999-8999-999999999999' }),
    ).resolves.toBeDefined();
  });

  it('renames, re-saves and keeps a single default view per report', async () => {
    const first = await create({ is_default: true });
    const second = await create({ name: 'Second' });
    const renamed = await service.update(reports, OWNER, second.report_saved_view_id, {
      name: 'Test Travel desk report',
      columns: ['employee_name'],
      is_default: true,
    });
    expect(renamed).toMatchObject({
      name: 'Test Travel desk report',
      columns: ['employee_name'],
      filters: { status: 'PAID' },
      is_default: true,
    });
    expect((await service.get(reports, OWNER, first.report_saved_view_id)).is_default).toBe(false);
    await expect(
      service.update(reports, OWNER, second.report_saved_view_id, { name: 'paid claims' }),
    ).rejects.toMatchObject({ status: 409 });
  });

  it('lists the user’s views with report filter, search and pagination, default first', async () => {
    await create({ name: 'B view' });
    await create({ name: 'A view', is_default: true });
    await create({
      name: 'Other',
      report_type: ExpenseReportType.ADVANCE_REQUESTS,
      filters: {},
      columns: [],
    });
    await create({}, { ...OWNER, company_id: '44444444-4444-4444-8444-444444444444' });

    const page = await service.list(reports, OWNER, {
      report_type: ExpenseReportType.EXPENSE_CLAIMS,
      search: 'view',
      page: 1,
      limit: 1,
    } as never);
    expect(page).toMatchObject({ total: 2, pages: 2 });
    expect(page.list.map((v) => v.name)).toEqual(['A view']);
  });

  it('hides other users’ views and soft-deletes', async () => {
    const view = await create();
    const stranger = { ...OWNER, user_id: '99999999-9999-4999-8999-999999999999' };
    await expect(service.get(reports, stranger, view.report_saved_view_id)).rejects.toMatchObject({
      status: 404,
    });
    await expect(
      service.remove(reports, stranger, view.report_saved_view_id),
    ).rejects.toMatchObject({
      status: 404,
    });
    await service.remove(reports, OWNER, view.report_saved_view_id);
    expect(db.tables[TABLE][0].deleted_at).toBeInstanceOf(Date);
    await expect(service.get(reports, OWNER, view.report_saved_view_id)).rejects.toMatchObject({
      status: 404,
    });
  });
});
