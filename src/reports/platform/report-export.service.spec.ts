import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { Logger } from '@nestjs/common';
import { faker } from '@faker-js/faker';
import { PdfService } from '../../common/pdf/pdf.service';
import { XlsxService } from '../../common/xlsx/xlsx.service';
import { ReportService } from '../report.service';
import {
  ReportExportFormat,
  ReportExportJobStatus,
  type ReportExportRequest,
} from './dto/report-export-job.dto';
import { EXPORT_MESSAGES, ReportExportService } from './report-export.service';

vi.mock('../../database/entity-mapping', () => ({ allEntities: [], entityMapping: {} }));

const OWNER = {
  company_id: '22222222-2222-4222-8222-222222222222',
  user_id: '11111111-1111-4111-8111-111111111111',
};

type Row = Record<string, any>;

/** Minimal in-memory stand-in for the DatabaseService wrappers the runner uses. */
function fakeDatabase() {
  const rows: Row[] = [];
  const matches = (row: Row, where: Row = {}) =>
    Object.entries(where).every(([key, value]) =>
      value !== null && typeof value === 'object' && !(value instanceof Date)
        ? true // FindOperators (ILike, In, ...) are asserted on the call instead
        : row[key] === value,
    );
  const visible = (where: Row) => rows.filter((row) => !row.deleted_at && matches(row, where));
  return {
    rows,
    create: vi.fn(async (_c: string, params: Row) => {
      const row = {
        report_export_job_id: faker.string.uuid(),
        report_export_job_code: `EXPRPT_${rows.length}`,
        created_at: new Date(),
        ...params,
      };
      rows.push(row);
      return { ...row };
    }),
    findOne: vi.fn(async (_c: string, options: Row) => {
      const row = visible(options.where)[0];
      if (!row) return null;
      const { file_content, ...rest } = row;
      return options.select?.file_content ? { ...rest, file_content } : { ...rest };
    }),
    find: vi.fn(async (_c: string, _options: Row): Promise<Row[]> => []),
    count: vi.fn(async (_c: string, _options: Row): Promise<number> => 0),
    updateOne: vi.fn(async (_c: string, options: Row, params: Row) => {
      const row = visible(options.where)[0];
      if (row) Object.assign(row, params);
      return row ?? null;
    }),
    update: vi.fn(async (_c: string, _options: Row, _params: Row): Promise<Row[]> => []),
    softDelete: vi.fn(async (_c: string, where: Row) => {
      for (const row of visible(where)) row.deleted_at = new Date();
      return { affected: 1 };
    }),
  };
}

function deferred() {
  let resolve!: () => void;
  let reject!: (error: Error) => void;
  const promise = new Promise<void>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

const sampleRows = [
  { 'Claim Number': 'EXPCLM_0134', 'Total Amount': 'INR 125' },
  { 'Claim Number': 'EXPCLM_0140', 'Total Amount': 'INR 61' },
];

function request(
  rows: () => Promise<AsyncIterable<Record<string, unknown>>> = async () =>
    (async function* () {
      yield* sampleRows;
    })(),
  format = ReportExportFormat.XLSX,
): ReportExportRequest {
  return {
    module: 'EXPENSE',
    report_type: 'expense-claims',
    report_title: 'Expense Claim Report',
    filename_base: 'expense-claims',
    format,
    filters: { status: 'PAID' },
    columns: ['claim_number', 'total_amount'],
    rows,
  };
}

/** Waits for background work: the job reaching a final status. */
async function settle(service: ReportExportService, id: string) {
  await vi.waitFor(async () => {
    const job = await service.get('EXPENSE', OWNER, id);
    expect([ReportExportJobStatus.COMPLETED, ReportExportJobStatus.FAILED]).toContain(job.status);
  });
}

describe('ReportExportService', () => {
  let db: ReturnType<typeof fakeDatabase>;
  let notifications: { sendPushNotification: ReturnType<typeof vi.fn> };
  let service: ReportExportService;

  beforeAll(() => Logger.overrideLogger(false));

  beforeEach(() => {
    // Generous for the fast path; slow-path tests shorten it themselves.
    vi.stubEnv('REPORT_EXPORT_SYNC_WAIT_MS', '5000');
    db = fakeDatabase();
    notifications = { sendPushNotification: vi.fn().mockResolvedValue({ status: 'sent' }) };
    service = new ReportExportService(
      db as never,
      new ReportService(new XlsxService(), new PdfService()),
      notifications as never,
      { get: () => ({ basePath: 'reports/expenses' }) } as never,
    );
  });

  afterEach(() => vi.unstubAllEnvs());

  it('returns a ready download when the report finishes quickly, without notifying', async () => {
    const job = await service.start(OWNER, request());
    expect(job).toMatchObject({
      status: ReportExportJobStatus.COMPLETED,
      row_count: 2,
      download_ready: true,
      download_path: `/reports/expenses/exports/${job.report_export_job_id}/download`,
      message: EXPORT_MESSAGES.COMPLETED,
      filters: { status: 'PAID' },
    });
    expect(job.file_name).toMatch(/^expense-claims-\d{4}-\d{2}-\d{2}\.xlsx$/);
    expect(db.rows[0]).toMatchObject({ company_id: OWNER.company_id, user_id: OWNER.user_id });

    const file = await service.download('EXPENSE', OWNER, job.report_export_job_id);
    expect(file.content.subarray(0, 2).toString()).toBe('PK'); // xlsx zip
    expect(file.mime_type).toContain('spreadsheetml');
    expect(notifications.sendPushNotification).not.toHaveBeenCalled();
  });

  it('answers "in progress" for slow reports, then notifies when the file is ready', async () => {
    vi.stubEnv('REPORT_EXPORT_SYNC_WAIT_MS', '20');
    const gate = deferred();
    const job = await service.start(
      OWNER,
      request(async () => {
        await gate.promise;
        return (async function* () {
          yield* sampleRows;
        })();
      }, ReportExportFormat.PDF),
    );
    expect(job).toMatchObject({
      status: ReportExportJobStatus.PROCESSING,
      download_ready: false,
      download_path: null,
      message: EXPORT_MESSAGES.PROCESSING,
    });
    await expect(
      service.download('EXPENSE', OWNER, job.report_export_job_id),
    ).rejects.toMatchObject({
      status: 409,
    });

    gate.resolve();
    await settle(service, job.report_export_job_id);
    await vi.waitFor(() => expect(db.rows[0].notification_status).toBe('sent'));

    expect(notifications.sendPushNotification).toHaveBeenCalledTimes(1);
    const [recipient, message] = notifications.sendPushNotification.mock.calls[0];
    expect(recipient).toEqual(OWNER);
    expect(message).toMatchObject({
      title: 'Expense Claim Report is ready to download',
      action_link: '/admin/reports',
    });
    // No download URL or report contents in the push payload.
    expect(JSON.stringify(message)).not.toMatch(/\/exports\/|EXPCLM|INR/);

    const file = await service.download('EXPENSE', OWNER, job.report_export_job_id);
    expect(file.content.subarray(0, 4).toString()).toBe('%PDF');
  });

  it('marks failed background exports, hides the raw error and notifies the requester', async () => {
    vi.stubEnv('REPORT_EXPORT_SYNC_WAIT_MS', '20');
    const job = await service.start(
      OWNER,
      request(async () => {
        await new Promise((resolve) => setTimeout(resolve, 80));
        throw new Error('relation "secret_table" does not exist');
      }),
    );
    expect(job.status).toBe(ReportExportJobStatus.PROCESSING);
    await settle(service, job.report_export_job_id);

    const failed = await service.get('EXPENSE', OWNER, job.report_export_job_id);
    expect(failed).toMatchObject({ status: ReportExportJobStatus.FAILED, download_ready: false });
    expect(failed.error_message).not.toContain('secret_table');
    await vi.waitFor(() => expect(notifications.sendPushNotification).toHaveBeenCalledTimes(1));
    expect(notifications.sendPushNotification.mock.calls[0][1].title).toContain(
      'could not be generated',
    );
    await expect(
      service.download('EXPENSE', OWNER, job.report_export_job_id),
    ).rejects.toMatchObject({
      status: 409,
      message: EXPORT_MESSAGES.FAILED,
    });
  });

  it('keeps the file when the notification cannot be delivered', async () => {
    vi.stubEnv('REPORT_EXPORT_SYNC_WAIT_MS', '20');
    notifications.sendPushNotification.mockRejectedValue(new Error('recipient not active'));
    const gate = deferred();
    const job = await service.start(
      OWNER,
      request(async () => {
        await gate.promise;
        return (async function* () {
          yield* sampleRows;
        })();
      }),
    );
    gate.resolve();
    await settle(service, job.report_export_job_id);
    await vi.waitFor(() => expect(db.rows[0].notification_status).toBe('failed'));
    expect(
      (await service.download('EXPENSE', OWNER, job.report_export_job_id)).content.length,
    ).toBeGreaterThan(0);
  });

  it('only lets the requesting user of the same company see, download or delete an export', async () => {
    const job = await service.start(OWNER, request());
    const strangers = [
      { ...OWNER, user_id: '99999999-9999-4999-8999-999999999999' },
      { ...OWNER, company_id: '44444444-4444-4444-8444-444444444444' },
    ];
    for (const stranger of strangers) {
      await expect(
        service.get('EXPENSE', stranger, job.report_export_job_id),
      ).rejects.toMatchObject({
        status: 404,
      });
      await expect(
        service.download('EXPENSE', stranger, job.report_export_job_id),
      ).rejects.toMatchObject({
        status: 404,
      });
      await expect(
        service.remove('EXPENSE', stranger, job.report_export_job_id),
      ).rejects.toMatchObject({
        status: 404,
      });
    }
    expect(db.softDelete).not.toHaveBeenCalled();

    expect(await service.remove('EXPENSE', OWNER, job.report_export_job_id)).toEqual({
      report_export_job_id: job.report_export_job_id,
      deleted: true,
    });
    expect(db.softDelete).toHaveBeenCalledWith('ReportExportJobEntity', {
      module: 'EXPENSE',
      report_export_job_id: job.report_export_job_id,
      ...OWNER,
    });
    expect(db.rows[0].deleted_at).toBeInstanceOf(Date); // soft delete: row kept
  });

  it('refuses expired downloads', async () => {
    const job = await service.start(OWNER, request());
    db.rows[0].expires_at = new Date(Date.now() - 1000);
    const dto = await service.get('EXPENSE', OWNER, job.report_export_job_id);
    expect(dto).toMatchObject({ download_ready: false, message: EXPORT_MESSAGES.EXPIRED });
    await expect(
      service.download('EXPENSE', OWNER, job.report_export_job_id),
    ).rejects.toMatchObject({
      status: 410,
    });
  });

  it('limits concurrent background exports and queues the rest', async () => {
    vi.stubEnv('REPORT_EXPORT_CONCURRENCY', '1');
    vi.stubEnv('REPORT_EXPORT_SYNC_WAIT_MS', '10');
    const first = deferred();
    const slow = (gate: ReturnType<typeof deferred>) =>
      request(async () => {
        await gate.promise;
        return (async function* () {
          yield* sampleRows;
        })();
      });
    const a = await service.start(OWNER, slow(first));
    const b = await service.start(OWNER, request());
    expect(a.status).toBe(ReportExportJobStatus.PROCESSING);
    expect(b.status).toBe(ReportExportJobStatus.QUEUED);
    expect(b.message).toBe(EXPORT_MESSAGES.QUEUED);

    first.resolve();
    await settle(service, a.report_export_job_id);
    await settle(service, b.report_export_job_id);
    expect((await service.get('EXPENSE', OWNER, b.report_export_job_id)).status).toBe(
      ReportExportJobStatus.COMPLETED,
    );
  });

  it('lists only the requester’s exports with filters, search and pagination', async () => {
    db.find.mockResolvedValue([
      { ...db.rows[0], report_export_job_id: 'x', status: 'COMPLETED', created_at: new Date() },
    ]);
    db.count.mockResolvedValue(21);
    const page = await service.list('EXPENSE', OWNER, {
      page: 3,
      limit: 10,
      search: '50%',
      status: ReportExportJobStatus.COMPLETED,
      report_type: 'expense-claims',
      format: ReportExportFormat.XLSX,
    } as never);
    expect(page).toMatchObject({ total: 21, page: 3, limit: 10, pages: 3 });
    expect(page.list).toHaveLength(1);

    const options = db.find.mock.calls[0][1] as Row;
    expect(options).toMatchObject({ skip: 20, take: 10, order: { created_at: 'DESC' } });
    expect(options.where).toHaveLength(2); // code OR title search
    for (const where of options.where) {
      expect(where).toMatchObject({
        ...OWNER,
        status: 'COMPLETED',
        report_type: 'expense-claims',
        format: 'xlsx',
      });
    }
    expect(options.where[0].report_export_job_code.value).toBe('%50\\%%');
    expect(db.count.mock.calls[0][1]).toEqual({ where: options.where });
  });

  it('fails interrupted jobs and clears expired files on startup, tolerating errors', async () => {
    await service.onModuleInit();
    expect(db.update).toHaveBeenCalledTimes(2);
    const [, interruptedWhere, interruptedPatch] = db.update.mock.calls[0] as Row[];
    expect(interruptedWhere.where.status.value).toEqual([
      ReportExportJobStatus.QUEUED,
      ReportExportJobStatus.PROCESSING,
    ]);
    expect(interruptedPatch).toMatchObject({ status: ReportExportJobStatus.FAILED });
    expect(db.update.mock.calls[1][2]).toEqual({ file_content: null });

    db.update.mockRejectedValue(new Error('database down'));
    await expect(service.onModuleInit()).resolves.toBeUndefined();
  });
});

describe('ReportExportService.buildFile', () => {
  const build = (
    stream: (rows: AsyncIterable<unknown>, sink: NodeJS.WritableStream) => unknown,
  ) => {
    const released = vi.fn();
    async function* rows() {
      try {
        for (let i = 0; i < 5; i++) yield { i };
      } finally {
        released();
      }
    }
    const service = new ReportExportService({} as never, { stream } as never, {} as never);
    const file = service.buildFile({
      report_title: 'People',
      filename_base: 'people',
      format: ReportExportFormat.PDF,
      rows: async () => rows(),
    } as never);
    return { file, released };
  };

  it('counts only the rows in the file and gives the connection back when the writer stops early', async () => {
    const { file, released } = build(async (rows, sink) => {
      let written = 0;
      for await (const _row of rows) if (++written > 3) break;
      sink.end();
    });
    await expect(file).resolves.toMatchObject({ row_count: 3 });
    expect(released).toHaveBeenCalledTimes(1);
  });

  it('gives the connection back when writing fails before the first row', async () => {
    const { file, released } = build(async () => {
      throw new Error('disk full');
    });
    await expect(file).rejects.toThrow('disk full');
    expect(released).toHaveBeenCalledTimes(1);
  });
});
