import {
  ConflictException,
  GoneException,
  Injectable,
  Logger,
  NotFoundException,
  Optional,
  type OnModuleInit,
} from '@nestjs/common';
import { Writable } from 'node:stream';
import { finished } from 'node:stream/promises';
import { ILike, In, IsNull, LessThan, Not, type FindOptionsWhere } from 'typeorm';
import { DatabaseService } from 'src/database/database.service';
import type { ReportExportJobEntity } from 'src/database/entities/report-export-job.entity';
import { ReportingNotificationsService } from 'src/common/notifications/reporting-notifications.service';
import { ReportService } from '../report.service';
import { REPORT_MIME } from '../report.types';
import { ReportProviderRegistry } from './report-provider.registry';
import {
  ReportExportJobStatus,
  type DownloadableReportFile,
  type GeneratedReportFile,
  type ReportExportJobDTO,
  type ReportExportJobListRequestDTO,
  type ReportExportRequest,
  type ReportExportRequester,
} from './dto/report-export-job.dto';

const COLLECTION = 'ReportExportJobEntity';
const ACTIVE = [ReportExportJobStatus.QUEUED, ReportExportJobStatus.PROCESSING];
const FAILED_MESSAGE = 'The report could not be generated. Please try running it again.';
const INTERRUPTED_MESSAGE = 'Report generation was interrupted. Please run the report again.';

export const EXPORT_MESSAGES = {
  [ReportExportJobStatus.QUEUED]:
    'Your report is being generated. We will notify you when it is ready to download.',
  [ReportExportJobStatus.PROCESSING]:
    'Your report is being generated. We will notify you when it is ready to download.',
  [ReportExportJobStatus.COMPLETED]: 'Your report is ready to download.',
  [ReportExportJobStatus.FAILED]: FAILED_MESSAGE,
  EXPIRED: 'This report download has expired. Please run the report again.',
} as const;

const intEnv = (name: string, fallback: number, min: number) => {
  const value = Number(process.env[name]);
  return Number.isFinite(value) && value >= min ? Math.floor(value) : fallback;
};

/** How long POST /exports waits for a quick report before answering "in progress". */
export const exportSyncWaitMs = () => intEnv('REPORT_EXPORT_SYNC_WAIT_MS', 5_000, 0);
/** Background exports running at once per API instance. */
const exportConcurrency = () => intEnv('REPORT_EXPORT_CONCURRENCY', 2, 1);
/** How long finished files stay downloadable. */
const exportTtlHours = () => intEnv('REPORT_EXPORT_TTL_HOURS', 168, 1);
/** Active jobs untouched this long are treated as interrupted (e.g. a restart). */
const staleAfterMinutes = () => intEnv('REPORT_EXPORT_STALE_MINUTES', 30, 1);
/** In-app page the notification opens; never a file URL (see docs/push-notifications.md). */
const downloadsActionLink = () => process.env.REPORT_DOWNLOADS_ACTION_LINK || '/admin/reports';

/** Excel sheet names: max 31 chars, none of * ? : \ / [ ], no quote at either end, not "History". */
export const sheetName = (title: string) => {
  const name = title
    .replace(/[*?:\\/[\]]/g, ' ')
    .slice(0, 31)
    .replace(/^[\s']+|[\s']+$/g, '');
  return !name || name.toLowerCase() === 'history' ? 'Report' : name;
};

/**
 * Runs report exports as tracked jobs. A quick report is finished before the
 * POST returns; a slow one keeps running in the background and the requester
 * is notified (inbox + push) when the file is ready to download.
 */
@Injectable()
export class ReportExportService implements OnModuleInit {
  private readonly logger = new Logger(ReportExportService.name);
  private running = 0;
  private readonly waiting: (() => void)[] = [];

  constructor(
    private readonly db: DatabaseService,
    private readonly reports: ReportService,
    private readonly notifications: ReportingNotificationsService,
    @Optional() private readonly registry?: ReportProviderRegistry,
  ) {}

  async onModuleInit(): Promise<void> {
    try {
      await this.recoverInterruptedJobs();
    } catch (error) {
      this.logger.warn(
        { event: 'report_export.recovery_failed', reason: (error as Error).message },
        'Could not recover interrupted report exports',
      );
    }
  }

  /**
   * Creates the job and starts it. Waits up to REPORT_EXPORT_SYNC_WAIT_MS; if
   * the file is not ready by then the job continues in the background and the
   * requester is notified on completion.
   */
  async start(
    requester: ReportExportRequester,
    request: ReportExportRequest,
  ): Promise<ReportExportJobDTO> {
    const job = await this.db.create<ReportExportJobEntity>(COLLECTION, {
      company_id: requester.company_id,
      user_id: requester.user_id,
      module: request.module,
      report_type: request.report_type,
      report_title: request.report_title,
      format: request.format,
      filters: request.filters,
      status: ReportExportJobStatus.QUEUED,
    });
    this.logger.log(
      this.logContext(job, { event: 'report_export.created' }),
      'Report export queued',
    );

    let detached = false;
    let settled = false;
    const run = this.runJob(job, request, () => detached).finally(() => {
      settled = true;
    });
    let timer: NodeJS.Timeout | undefined;
    await Promise.race([
      run,
      new Promise<void>((resolve) => {
        timer = setTimeout(resolve, exportSyncWaitMs());
      }),
    ]);
    clearTimeout(timer);
    if (!settled) detached = true;

    return this.get(request.module, requester, job.report_export_job_id);
  }

  async list(module: string, requester: ReportExportRequester, dto: ReportExportJobListRequestDTO) {
    const base: FindOptionsWhere<ReportExportJobEntity> = {
      module,
      company_id: requester.company_id,
      user_id: requester.user_id,
      ...(dto.status ? { status: dto.status } : {}),
      ...(dto.report_type ? { report_type: dto.report_type } : {}),
      ...(dto.format ? { format: dto.format } : {}),
    };
    const search = dto.search?.trim();
    const pattern = search ? `%${search.replace(/[\\%_]/g, (ch) => `\\${ch}`)}%` : undefined;
    const where = pattern
      ? [
          { ...base, report_export_job_code: ILike(pattern) },
          { ...base, report_title: ILike(pattern) },
        ]
      : base;

    const [jobs, total] = await Promise.all([
      this.db.find<ReportExportJobEntity>(COLLECTION, {
        where,
        order: { created_at: 'DESC' },
        skip: (dto.page - 1) * dto.limit,
        take: dto.limit,
      }),
      this.db.count<ReportExportJobEntity>(COLLECTION, { where }),
    ]);
    return {
      list: jobs.map((job) => this.toDTO(job)),
      total,
      page: dto.page,
      limit: dto.limit,
      pages: Math.max(1, Math.ceil(total / dto.limit)),
    };
  }

  async get(
    module: string,
    requester: ReportExportRequester,
    id: string,
  ): Promise<ReportExportJobDTO> {
    return this.toDTO(await this.findOwned(module, requester, id));
  }

  async download(
    module: string,
    requester: ReportExportRequester,
    id: string,
  ): Promise<DownloadableReportFile> {
    const job = await this.findOwned(module, requester, id);
    if (job.status !== ReportExportJobStatus.COMPLETED) {
      throw new ConflictException(
        job.status === ReportExportJobStatus.FAILED
          ? FAILED_MESSAGE
          : EXPORT_MESSAGES[ReportExportJobStatus.PROCESSING],
      );
    }
    if (this.isExpired(job)) throw new GoneException(EXPORT_MESSAGES.EXPIRED);

    const withFile = await this.db.findOne<ReportExportJobEntity>(COLLECTION, {
      where: this.ownedWhere(module, requester, id),
      select: { report_export_job_id: true, file_name: true, mime_type: true, file_content: true },
    });
    if (!withFile?.file_content) throw new GoneException(EXPORT_MESSAGES.EXPIRED);

    this.logger.log(
      this.logContext(job, { event: 'report_export.downloaded' }),
      'Report downloaded',
    );
    return {
      file_name: withFile.file_name ?? `report.${job.format}`,
      mime_type: withFile.mime_type ?? 'application/octet-stream',
      content: withFile.file_content,
    };
  }

  /** Soft delete; the row (and file) remain recoverable until purged. */
  async remove(module: string, requester: ReportExportRequester, id: string) {
    const job = await this.findOwned(module, requester, id);
    await this.db.softDelete<ReportExportJobEntity>(
      COLLECTION,
      this.ownedWhere(module, requester, id),
    );
    this.logger.log(
      this.logContext(job, { event: 'report_export.deleted' }),
      'Report export deleted',
    );
    return { report_export_job_id: id, deleted: true };
  }

  // --- internals ------------------------------------------------------------------

  private async runJob(
    job: ReportExportJobEntity,
    request: ReportExportRequest,
    isDetached: () => boolean,
  ): Promise<void> {
    await this.acquireSlot();
    const startedAt = Date.now();
    const where = {
      where: { report_export_job_id: job.report_export_job_id, company_id: job.company_id },
    };
    try {
      await this.db.updateOne<ReportExportJobEntity>(COLLECTION, where, {
        status: ReportExportJobStatus.PROCESSING,
        started_at: new Date(),
      });
      const file = await this.buildFile(request);
      await this.db.updateOne<ReportExportJobEntity>(COLLECTION, where, {
        status: ReportExportJobStatus.COMPLETED,
        row_count: file.row_count,
        file_name: file.file_name,
        mime_type: file.mime_type,
        file_size: file.buffer.length,
        file_content: file.buffer,
        error_message: null,
        completed_at: new Date(),
        expires_at: new Date(Date.now() + exportTtlHours() * 3_600_000),
      });
      this.logger.log(
        this.logContext(job, {
          event: 'report_export.completed',
          rows: file.row_count,
          bytes: file.buffer.length,
          duration_ms: Date.now() - startedAt,
          background: isDetached(),
        }),
        'Report export completed',
      );
      if (isDetached()) await this.notify(job, true);
    } catch (error) {
      // Background work has no request to report to: persist the FAILED state.
      this.logger.error(
        this.logContext(job, {
          event: 'report_export.failed',
          reason: (error as Error).message,
          duration_ms: Date.now() - startedAt,
        }),
        'Report export failed',
      );
      try {
        await this.db.updateOne<ReportExportJobEntity>(COLLECTION, where, {
          status: ReportExportJobStatus.FAILED,
          error_message: FAILED_MESSAGE,
          completed_at: new Date(),
        });
        if (isDetached()) await this.notify(job, false);
      } catch (persistError) {
        this.logger.error(
          this.logContext(job, {
            event: 'report_export.failed_state_not_saved',
            reason: (persistError as Error).message,
          }),
          'Could not save report export failure',
        );
      }
    } finally {
      this.releaseSlot();
    }
  }

  /** Streams rows into the file writer; only the finished file is held in memory. */
  async buildFile(request: ReportExportRequest): Promise<GeneratedReportFile> {
    const date = new Date().toISOString().slice(0, 10);
    const file_name = `${request.filename_base}-${date}.${request.format}`;
    const options = {
      format: request.format,
      title: request.report_title,
      filename: file_name,
      sheetName: sheetName(request.report_title),
    };
    const rows = (await request.rows())[Symbol.asyncIterator]();
    const first = await rows.next();

    if (first.done) {
      const empty = await this.reports.generate([], options);
      return { buffer: empty.buffer, row_count: 0, file_name, mime_type: empty.mimeType };
    }

    let row_count = 0;
    // Counted once the writer asks for the next row, so rows a PDF leaves out aren't counted.
    async function* all() {
      for (let next = first; !next.done; next = await rows.next()) {
        yield next.value;
        row_count++;
      }
    }
    const chunks: Buffer[] = [];
    const sink = new Writable({
      write(chunk: Buffer | string, _encoding, callback) {
        chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
        callback();
      },
    });
    try {
      await this.reports.stream(all(), sink, options);
      if (!sink.writableFinished) await finished(sink);
    } finally {
      // The writer may stop early (row limit, error); this gives the database connection back.
      await rows.return?.();
    }
    return {
      buffer: Buffer.concat(chunks),
      row_count,
      file_name,
      mime_type: REPORT_MIME[request.format],
    };
  }

  private async notify(job: ReportExportJobEntity, success: boolean): Promise<void> {
    let status = 'failed';
    try {
      const result = await this.notifications.sendPushNotification(
        { company_id: job.company_id, user_id: job.user_id },
        success
          ? {
              title: `${job.report_title} is ready to download`,
              body: `Your ${job.format.toUpperCase()} report is ready. Open Reports to download it.`,
              action_link: downloadsActionLink(),
            }
          : {
              title: `${job.report_title} could not be generated`,
              body: 'Please try running the report again.',
              action_link: downloadsActionLink(),
            },
      );
      status = result.status;
    } catch (error) {
      this.logger.warn(
        this.logContext(job, {
          event: 'report_export.notification_failed',
          reason: (error as Error).message,
        }),
        'Report export notification failed',
      );
    }
    await this.db.updateOne<ReportExportJobEntity>(
      COLLECTION,
      { where: { report_export_job_id: job.report_export_job_id, company_id: job.company_id } },
      { notification_status: status },
    );
  }

  /** Fails jobs orphaned by a restart and drops expired files to free space. */
  private async recoverInterruptedJobs(): Promise<void> {
    const staleBefore = new Date(Date.now() - staleAfterMinutes() * 60_000);
    const interrupted = await this.db.update<ReportExportJobEntity>(
      COLLECTION,
      { where: { status: In(ACTIVE), updated_at: LessThan(staleBefore) } },
      {
        status: ReportExportJobStatus.FAILED,
        error_message: INTERRUPTED_MESSAGE,
        completed_at: new Date(),
      },
    );
    const expired = await this.db.update<ReportExportJobEntity>(
      COLLECTION,
      { where: { expires_at: LessThan(new Date()), file_content: Not(IsNull()) } },
      { file_content: null },
    );
    this.logger.log(
      {
        event: 'report_export.recovered',
        interrupted: interrupted?.length ?? 0,
        expired_files_cleared: expired?.length ?? 0,
      },
      'Report export housekeeping done',
    );
  }

  private ownedWhere(module: string, requester: ReportExportRequester, id: string) {
    return {
      module,
      report_export_job_id: id,
      company_id: requester.company_id,
      user_id: requester.user_id,
    };
  }

  private async findOwned(
    module: string,
    requester: ReportExportRequester,
    id: string,
  ): Promise<ReportExportJobEntity> {
    const job = await this.db.findOne<ReportExportJobEntity>(COLLECTION, {
      where: this.ownedWhere(module, requester, id),
    });
    if (!job) throw new NotFoundException('Report export not found.');
    return job;
  }

  private isExpired(job: ReportExportJobEntity): boolean {
    return !!job.expires_at && new Date(job.expires_at).getTime() <= Date.now();
  }

  toDTO(job: ReportExportJobEntity): ReportExportJobDTO {
    const expired = this.isExpired(job);
    const ready = job.status === ReportExportJobStatus.COMPLETED && !expired;
    const status = job.status as ReportExportJobStatus;
    return {
      report_export_job_id: job.report_export_job_id,
      report_export_job_code: job.report_export_job_code,
      module: job.module,
      report_type: job.report_type,
      report_title: job.report_title,
      format: job.format,
      filters: job.filters ?? {},
      status: job.status,
      row_count: job.row_count ?? null,
      file_name: job.file_name ?? null,
      file_size: job.file_size ?? null,
      error_message: job.error_message ?? null,
      started_at: job.started_at ?? null,
      completed_at: job.completed_at ?? null,
      expires_at: job.expires_at ?? null,
      created_at: job.created_at,
      download_ready: ready,
      download_path: ready
        ? `/${this.basePath(job.module)}/exports/${job.report_export_job_id}/download`
        : null,
      message:
        status === ReportExportJobStatus.COMPLETED && expired
          ? EXPORT_MESSAGES.EXPIRED
          : (EXPORT_MESSAGES[status] ?? EXPORT_MESSAGES[ReportExportJobStatus.PROCESSING]),
    };
  }

  /** Route prefix of the job's report module, for the download path. */
  private basePath(module: string): string {
    try {
      return this.registry?.get(module).basePath ?? 'reports';
    } catch {
      return 'reports';
    }
  }

  private logContext(job: ReportExportJobEntity, extra: Record<string, unknown>) {
    return {
      ...extra,
      report_export_job_id: job.report_export_job_id,
      report_export_job_code: job.report_export_job_code,
      report_type: job.report_type,
      format: job.format,
      company_id: job.company_id,
      user_id: job.user_id,
    };
  }

  private acquireSlot(): Promise<void> {
    if (this.running < exportConcurrency()) {
      this.running++;
      return Promise.resolve();
    }
    return new Promise((resolve) => this.waiting.push(resolve));
  }

  private releaseSlot(): void {
    const next = this.waiting.shift();
    if (next) next();
    else this.running--;
  }
}
