import { describe, expect, it, vi } from 'vitest';
import { ArgumentMetadata, ValidationPipe } from '@nestjs/common';
import { GUARDS_METADATA, PIPES_METADATA } from '@nestjs/common/constants';
import { REQUIRED_PERMISSIONS_KEY } from '../../auth/auth.decorators';
import { JwtAuthGuard } from '../../auth/jwt-auth.guard';
import { PermissionGuard } from '../../auth/permission.guard';
import { MODULE_NAME, RolePermissionType } from '../../common/enum';
import {
  ExpenseReportRequestDTO,
  ExpenseReportType,
  REPORT_MODULE_EXPENSE,
} from './dto/expense-report.dto';
import { CreateReportExportDTO, ReportExportFormat } from '../platform/dto/report-export-job.dto';
import { ExpenseReportsController } from './expense-reports.controller';
import { ExpenseReportPlatformController } from './expense-reports.module';

vi.mock('../../database/entity-mapping', () => ({ allEntities: [], entityMapping: {} }));

const user = {
  user_id: '11111111-1111-4111-8111-111111111111',
  company_id: '22222222-2222-4222-8222-222222222222',
};
const req = { user } as never;
const res = () => ({
  locals: {} as Record<string, unknown>,
  set: vi.fn().mockReturnThis(),
  send: vi.fn(),
});

function controller() {
  const reports = {
    reports: () => [{ type: 'expense-claims', title: 'Expense Claim Report' }],
    columns: vi.fn().mockReturnValue([]),
    run: vi.fn().mockResolvedValue({ list: [], total: 0, page: 1, limit: 10, pages: 1 }),
    catalog: vi.fn().mockReturnValue({ list: [], total: 10 }),
    filterOptions: vi.fn().mockResolvedValue({}),
    exportRequest: vi.fn().mockReturnValue({ report_type: 'expense-claims' }),
  };
  const exports = {
    start: vi
      .fn()
      .mockResolvedValue({ status: 'PROCESSING', message: 'Your report is being generated.' }),
    list: vi.fn().mockResolvedValue({ list: [] }),
    get: vi
      .fn()
      .mockResolvedValue({ status: 'COMPLETED', message: 'Your report is ready to download.' }),
    download: vi.fn().mockResolvedValue({
      file_name: 'expense claims "2026".xlsx',
      mime_type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      content: Buffer.from('PK'),
    }),
    remove: vi.fn().mockResolvedValue({ deleted: true }),
  };
  return {
    reports,
    exports,
    controller: new ExpenseReportsController(reports as never),
    platform: new ExpenseReportPlatformController(
      { get: () => reports } as never,
      exports as never,
      {} as never,
      {} as never,
    ) as any,
  };
}

describe('ExpenseReportsController', () => {
  it.each([ExpenseReportsController, ExpenseReportPlatformController])(
    '%o requires a valid token and the EXPENSE VIEW_EXPENSE_DASHBOARD permission',
    (cls) => {
      expect(Reflect.getMetadata(GUARDS_METADATA, cls)).toEqual([JwtAuthGuard, PermissionGuard]);
      expect(Reflect.getMetadata(REQUIRED_PERMISSIONS_KEY, cls)).toEqual([
        { module: MODULE_NAME.EXPENSE, action: RolePermissionType.VIEW_EXPENSE_DASHBOARD },
      ]);
    },
  );

  it('views and schedules use the token’s user and company, never request data', async () => {
    const views = {
      create: vi.fn(),
      update: vi.fn(),
      list: vi.fn(),
      get: vi.fn(),
      remove: vi.fn(),
    };
    const schedules = {
      create: vi.fn(),
      recipients: vi.fn(),
      logs: vi.fn(),
      options: vi.fn().mockReturnValue({}),
    };
    const provider = { module: REPORT_MODULE_EXPENSE };
    const c = new ExpenseReportPlatformController(
      { get: () => provider } as never,
      {} as never,
      views as never,
      schedules as never,
    ) as any;
    const requester = { ...user, user };
    const id = '33333333-3333-4333-8333-333333333333';
    await c.createView({ name: 'x' } as never, req, res() as never);
    await c.updateView(id, { name: 'y' } as never, req, res() as never);
    await c.createSchedule({ name: 'z' } as never, req, res() as never);
    await c.scheduleRecipients({ page: 1, limit: 10 } as never, req, res() as never);
    await c.scheduleLogs(id, { page: 1, limit: 10 } as never, req, res() as never);
    expect(views.create).toHaveBeenCalledWith(provider, requester, { name: 'x' });
    expect(views.update).toHaveBeenCalledWith(provider, requester, id, { name: 'y' });
    expect(schedules.create).toHaveBeenCalledWith(provider, requester, { name: 'z' });
    expect(schedules.recipients).toHaveBeenCalledWith(user.company_id, { page: 1, limit: 10 });
    expect(schedules.logs).toHaveBeenCalledWith(provider, requester, id, { page: 1, limit: 10 });
  });

  it('returns the column list for a report', async () => {
    const { platform, reports } = controller();
    expect(
      await platform.columns(ExpenseReportType.EXPENSE_CLAIMS, req, res() as never),
    ).toMatchObject({
      columns: [],
      type: ExpenseReportType.EXPENSE_CLAIMS,
    });
    expect(reports.columns).toHaveBeenCalledWith(ExpenseReportType.EXPENSE_CLAIMS);
  });

  it('rejects unknown parameters such as company_id through the class validation pipe', async () => {
    const [pipe] = Reflect.getMetadata(
      PIPES_METADATA,
      ExpenseReportsController,
    ) as ValidationPipe[];
    const query: ArgumentMetadata = { type: 'query', metatype: ExpenseReportRequestDTO };
    await expect(pipe.transform({ company_id: 'x' }, query)).rejects.toMatchObject({ status: 400 });
    const body: ArgumentMetadata = { type: 'body', metatype: CreateReportExportDTO };
    await expect(pipe.transform({ format: 'csv' }, body)).rejects.toMatchObject({ status: 400 });
    await expect(
      pipe.transform({ format: 'pdf', filters: { status: 'PAID' } }, body),
    ).resolves.toMatchObject({
      format: 'pdf',
    });
  });

  it('runs each report for the token’s company', async () => {
    const { controller: c, reports } = controller();
    const r = res();
    const dto = { page: 1, limit: 10 } as ExpenseReportRequestDTO;
    await c.expenseClaims(dto, req, r as never);
    await c.projectWiseExpenses(dto, req, r as never);
    expect(reports.run).toHaveBeenNthCalledWith(
      1,
      ExpenseReportType.EXPENSE_CLAIMS,
      user.company_id,
      dto,
    );
    expect(reports.run).toHaveBeenNthCalledWith(
      2,
      ExpenseReportType.PROJECT_WISE_EXPENSES,
      user.company_id,
      dto,
    );
    expect(r.locals.message).toBe('Record successfully found.');
  });

  it('starts exports for the token’s user and returns the in-progress message', async () => {
    const { platform: c, reports, exports } = controller();
    const r = res();
    const job = await c.createExport(
      ExpenseReportType.EXPENSE_CLAIMS,
      { format: ReportExportFormat.XLSX, filters: { status: 'PAID' } } as CreateReportExportDTO,
      req,
      r as never,
    );
    expect(reports.exportRequest).toHaveBeenCalledWith(
      ExpenseReportType.EXPENSE_CLAIMS,
      { ...user, user },
      ReportExportFormat.XLSX,
      { status: 'PAID' },
      undefined,
    );
    expect(exports.start).toHaveBeenCalledWith(
      { ...user, user },
      { report_type: 'expense-claims' },
    );
    expect(job.status).toBe('PROCESSING');
    expect(r.locals.message).toBe('Your report is being generated.');
  });

  it('scopes export history, status, download and delete to the token’s user', async () => {
    const { platform: c, exports } = controller();
    const id = '33333333-3333-4333-8333-333333333333';
    await c.listExports({ page: 1, limit: 10 } as never, req, res() as never);
    await c.getExport(id, req, res() as never);
    await c.removeExport(id, req, res() as never);
    expect(exports.list).toHaveBeenCalledWith(
      REPORT_MODULE_EXPENSE,
      { ...user, user },
      { page: 1, limit: 10 },
    );
    expect(exports.get).toHaveBeenCalledWith(REPORT_MODULE_EXPENSE, { ...user, user }, id);
    expect(exports.remove).toHaveBeenCalledWith(REPORT_MODULE_EXPENSE, { ...user, user }, id);
  });

  it('sends the file as a private attachment with a safe file name', async () => {
    const { platform: c } = controller();
    const r = res();
    await c.download('33333333-3333-4333-8333-333333333333', req, r as never);
    expect(r.set).toHaveBeenCalledWith(
      expect.objectContaining({
        'Content-Disposition': 'attachment; filename="expense_claims__2026_.xlsx"',
        'Content-Length': '2',
        'Cache-Control': 'private, no-store',
      }),
    );
    expect(r.send).toHaveBeenCalledWith(Buffer.from('PK'));
  });
});
