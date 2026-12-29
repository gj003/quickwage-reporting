import { Logger, ValidationPipe, type Type } from '@nestjs/common';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeDatabase, type FakeDatabase } from '../../platform/fake-database.testspec';
import { ReportGoneException } from '../../platform/report-gone.exception';
import {
  EmployeeReportShortcutListRequestDTO,
  EmployeeReportShortcutParamsDTO,
  SetEmployeeReportFavouriteDTO,
} from './dto/employee-report-shortcut.dto.js';
import { EmployeeReportShortcutService } from './employee-report-shortcut.service.js';

vi.mock('../../../database/entity-mapping', () => ({ allEntities: [], entityMapping: {} }));

const TABLE = 'EmployeeReportShortcutEntity';
const ME = { company_id: 'c1', user_id: 'u1' };
const COLLEAGUE = { company_id: 'c1', user_id: 'u2' };
const CUSTOM_ID = '11111111-1111-4111-8111-111111111111';

describe('EmployeeReportShortcutService', () => {
  let db: FakeDatabase;
  let findVisible: ReturnType<typeof vi.fn>;
  let service: EmployeeReportShortcutService;

  beforeAll(() => Logger.overrideLogger(false));
  beforeEach(() => {
    db = fakeDatabase();
    findVisible = vi.fn(async () => ({}));
    service = new EmployeeReportShortcutService(db as never, { findVisible } as never);
  });

  const list = (extra: object = {}, as = ME) =>
    service.list(as, { page: 1, limit: 10, ...extra } as EmployeeReportShortcutListRequestDTO);

  it('keeps one row per user and report for both uses', async () => {
    expect(await service.setFavourite(ME, 'birthday-report', true)).toEqual({
      report_key: 'birthday-report',
      is_favourite: true,
      last_used_at: null,
    });
    const used = await service.markUsed(ME, 'birthday-report');
    expect(used).toMatchObject({ is_favourite: true, last_used_at: expect.any(Date) });
    expect(await service.setFavourite(ME, 'birthday-report', false)).toEqual({
      ...used,
      is_favourite: false,
    });
    expect(db.tables[TABLE]).toHaveLength(1);
    expect(db.acquireTransactionLock).toHaveBeenCalledWith(
      'employee_report_shortcut:u1:birthday-report',
    );
  });

  it('shows each user only their own, with a favourite filter, search and pages', async () => {
    await service.setFavourite(ME, 'birthday-report', true);
    await service.markUsed(ME, 'all-employees');
    await service.setFavourite(COLLEAGUE, 'work-type', true);

    expect(await list()).toMatchObject({ total: 2, page: 1, limit: 10, pages: 1 });
    expect((await list({ is_favourite: true })).list).toMatchObject([
      { report_key: 'birthday-report' },
    ]);
    expect((await list({ is_favourite: false })).list).toMatchObject([
      { report_key: 'all-employees' },
    ]);
    expect((await list({ search: 'birth' })).total).toBe(1);
    expect(await list({ page: 2, limit: 1 })).toMatchObject({ total: 2, pages: 2 });
    expect((await list({}, COLLEAGUE)).list).toMatchObject([{ report_key: 'work-type' }]);
    expect((await list({}, { company_id: 'c2', user_id: 'u1' })).total).toBe(0);
  });

  it('accepts a custom report only when the user can open it', async () => {
    await service.markUsed(ME, `custom-${CUSTOM_ID}`);
    expect(findVisible).toHaveBeenCalledWith(ME, CUSTOM_ID);
    findVisible.mockRejectedValueOnce(new ReportGoneException('Custom report not found.'));
    await expect(
      service.setFavourite(COLLEAGUE, `custom-${CUSTOM_ID}`, true),
    ).rejects.toMatchObject({ status: 404 });
    expect(db.tables[TABLE]).toHaveLength(1);
  });

  it('takes out a favourite whose report is gone', async () => {
    await service.setFavourite(ME, `custom-${CUSTOM_ID}`, true);
    findVisible.mockRejectedValue(new ReportGoneException('Custom report not found.'));
    await expect(service.setFavourite(ME, `custom-${CUSTOM_ID}`, false)).resolves.toMatchObject({
      is_favourite: false,
    });
  });

  describe('requests', () => {
    const pipe = new ValidationPipe({
      transform: true,
      whitelist: true,
      forbidNonWhitelisted: true,
    });
    const check = (metatype: Type, value: object, type: 'body' | 'query' | 'param' = 'body') =>
      pipe.transform(value, { type, metatype });

    it('accepts report ids only', async () => {
      const key = (report_key: string) =>
        check(EmployeeReportShortcutParamsDTO, { report_key }, 'param');
      await expect(key(`custom-${CUSTOM_ID}`)).resolves.toBeDefined();
      for (const bad of ['', 'Birthday', 'a_b', '../x', '-a', 'a'.repeat(81)])
        await expect(key(bad), bad).rejects.toMatchObject({ status: 400 });
    });

    it('needs a real true or false, and reads the filter from the address', async () => {
      await expect(
        check(SetEmployeeReportFavouriteDTO, { is_favourite: false }),
      ).resolves.toMatchObject({ is_favourite: false });
      for (const bad of [{}, { is_favourite: 'yes' }, { is_favourite: true, user_id: 'u2' }])
        await expect(check(SetEmployeeReportFavouriteDTO, bad)).rejects.toMatchObject({
          status: 400,
        });
      const query = (value: object) => check(EmployeeReportShortcutListRequestDTO, value, 'query');
      await expect(query({ is_favourite: 'false' })).resolves.toMatchObject({
        is_favourite: false,
        page: 1,
        limit: 10,
      });
      await expect(query({ is_favourite: 'maybe' })).rejects.toMatchObject({ status: 400 });
      await expect(query({ limit: '501' })).rejects.toMatchObject({ status: 400 });
    });
  });
});
