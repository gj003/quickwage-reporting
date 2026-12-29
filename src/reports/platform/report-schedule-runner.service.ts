import { Injectable, Logger, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';
import { DatabaseService } from 'src/database/database.service';
import type { ReportScheduleEntity } from 'src/database/entities/report-schedule.entity';
import type { ReportScheduleRunEntity } from 'src/database/entities/report-schedule-run.entity';
import type { UserEntity } from 'src/database/entities/user.entity';
import { MailService } from 'src/common/mail/mail.service';
import { hasPermission } from 'src/auth/permission.guard';
import type { ReportExportFormat } from './dto/report-export-job.dto';
import { ReportScheduleRunStatus, ReportScheduleStatus } from './dto/report-schedule.dto';
import { ReportExportService } from './report-export.service';
import { ReportGoneException } from './report-gone.exception';
import { ReportProviderRegistry } from './report-provider.registry';
import { ReportScheduleService } from './report-schedule.service';
import { nextRunAt } from './report-schedule.timing';

const SCHEDULES = 'ReportScheduleEntity';
const RUNS = 'ReportScheduleRunEntity';
const FAILED_MESSAGE = 'The report could not be generated or emailed.';
const NO_ACCESS_MESSAGE = 'The schedule owner no longer has access to this report.';
const GONE_MESSAGE =
  'The report was deleted or is no longer shared with the schedule owner, so the schedule was paused.';
const NO_RECIPIENTS_MESSAGE = 'None of the recipients is an active employee.';

const intEnv = (name: string, fallback: number, min: number) => {
  const value = Number(process.env[name]);
  return Number.isFinite(value) && value >= min ? Math.floor(value) : fallback;
};

/**
 * Sends due report schedules. Every API instance polls; due rows are claimed
 * with FOR UPDATE SKIP LOCKED, so each slot is sent once. A missed slot (API
 * down) is sent once on the next poll, then the schedule moves to its next slot.
 */
@Injectable()
export class ReportScheduleRunnerService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(ReportScheduleRunnerService.name);
  private timer?: NodeJS.Timeout;
  private ticking = false;

  constructor(
    private readonly db: DatabaseService,
    private readonly registry: ReportProviderRegistry,
    private readonly exports: ReportExportService,
    private readonly schedules: ReportScheduleService,
    private readonly mail: MailService,
  ) {}

  onModuleInit() {
    if (process.env.REPORT_SCHEDULER_ENABLED === 'false') return;
    const interval = intEnv('REPORT_SCHEDULER_INTERVAL_MS', 60_000, 5_000);
    this.timer = setInterval(() => void this.tick(), interval);
    this.timer.unref();
  }

  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
  }

  /** Claims and sends due schedules; returns how many were processed. */
  async tick(now = new Date()): Promise<number> {
    if (this.ticking) return 0;
    this.ticking = true;
    try {
      const claimed = await this.claimDue(now);
      for (const { schedule, run } of claimed) await this.execute(schedule, run);
      return claimed.length;
    } catch (error) {
      this.logger.error(
        { event: 'report_schedule.tick_failed', reason: (error as Error).message },
        'Report scheduler tick failed',
      );
      return 0;
    } finally {
      this.ticking = false;
    }
  }

  /** Books the run and advances next_run_at in one transaction. */
  private claimDue(now: Date) {
    const batch = intEnv('REPORT_SCHEDULER_BATCH', 5, 1);
    return this.db.runInTransaction(async (trx) => {
      const due = (await trx
        .createQueryBuilder(SCHEDULES, 's')
        .where('s.status = :status', { status: ReportScheduleStatus.ACTIVE })
        .andWhere('s.next_run_at <= :now', { now })
        .orderBy('s.next_run_at', 'ASC')
        .limit(batch)
        .setLock('pessimistic_write')
        .setOnLocked('skip_locked')
        .getMany()) as ReportScheduleEntity[];

      const claimed: { schedule: ReportScheduleEntity; run: ReportScheduleRunEntity }[] = [];
      for (const schedule of due) {
        const run = await trx.create<ReportScheduleRunEntity>(RUNS, {
          company_id: schedule.company_id,
          report_schedule_id: schedule.report_schedule_id,
          status: ReportScheduleRunStatus.RUNNING,
          scheduled_for: schedule.next_run_at!,
        });
        await trx.updateOne<ReportScheduleEntity>(
          SCHEDULES,
          { where: { report_schedule_id: schedule.report_schedule_id } },
          { next_run_at: nextRunAt(schedule, now), last_run_at: now },
        );
        claimed.push({ schedule, run });
      }
      return claimed;
    });
  }

  async execute(schedule: ReportScheduleEntity, run: ReportScheduleRunEntity): Promise<void> {
    const startedAt = Date.now();
    let status = ReportScheduleRunStatus.FAILED;
    let isGone = false;
    let error_message: string | null = FAILED_MESSAGE;
    let row_count: number | null = null;
    let recipient_count: number | null = null;

    try {
      const provider = this.registry.get(schedule.module);
      const owner = await this.loadOwner(schedule);
      if (!owner || (provider.permission && !hasPermission(owner, provider.permission))) {
        error_message = NO_ACCESS_MESSAGE;
      } else {
        const people = await this.schedules.people(
          schedule.company_id,
          [...schedule.recipient_user_ids, ...schedule.cc_user_ids],
          true,
        );
        const emails = (ids: string[]) =>
          ids.map((id) => people.get(id)?.email).filter((email): email is string => !!email);
        const to = emails(schedule.recipient_user_ids);
        const cc = emails(schedule.cc_user_ids).filter((email) => !to.includes(email));
        if (!to.length) {
          status = ReportScheduleRunStatus.SKIPPED;
          error_message = NO_RECIPIENTS_MESSAGE;
        } else {
          // Runs as the owner would: their company, user and roles.
          const request = await provider.exportRequest(
            schedule.report_type,
            {
              company_id: schedule.company_id,
              user_id: schedule.created_by,
              user: owner,
              is_emailed: true,
            },
            schedule.format as ReportExportFormat,
            schedule.filters ?? {},
            schedule.columns?.length ? schedule.columns : undefined,
          );
          const file = await this.exports.buildFile(request);
          await this.mail.sendMail({
            to,
            cc: cc.length ? cc : undefined,
            subject: schedule.email_subject,
            text: [
              schedule.email_note,
              `Attached is the ${request.report_title} (${file.row_count} record${file.row_count === 1 ? '' : 's'}), sent by the schedule "${schedule.name}".`,
            ]
              .filter(Boolean)
              .join('\n\n'),
            attachments: [
              { filename: file.file_name, content: file.buffer, contentType: file.mime_type },
            ],
          });
          status = ReportScheduleRunStatus.SENT;
          error_message = null;
          row_count = file.row_count;
          recipient_count = to.length + cc.length;
        }
      }
    } catch (error) {
      // No request to report to: persist the failure on the run instead.
      isGone = error instanceof ReportGoneException;
      if (isGone) error_message = GONE_MESSAGE;
      this.logger.error(
        {
          event: 'report_schedule.run_failed',
          report_schedule_id: schedule.report_schedule_id,
          report_schedule_run_id: run.report_schedule_run_id,
          reason: (error as Error).message,
        },
        'Scheduled report failed',
      );
    }

    await this.db.updateOne<ReportScheduleRunEntity>(
      RUNS,
      { where: { report_schedule_run_id: run.report_schedule_run_id } },
      { status, error_message, row_count, recipient_count, completed_at: new Date() },
    );
    await this.db.updateOne<ReportScheduleEntity>(
      SCHEDULES,
      { where: { report_schedule_id: schedule.report_schedule_id } },
      { last_run_status: status, ...(isGone ? { status: ReportScheduleStatus.PAUSED } : {}) },
    );
    this.logger.log(
      {
        event: 'report_schedule.run_finished',
        report_schedule_id: schedule.report_schedule_id,
        module: schedule.module,
        report_schedule_run_id: run.report_schedule_run_id,
        report_type: schedule.report_type,
        company_id: schedule.company_id,
        status,
        rows: row_count,
        recipients: recipient_count,
        duration_ms: Date.now() - startedAt,
      },
      'Scheduled report finished',
    );
  }

  /**
   * The report runs with the owner's access, so load the owner (with roles)
   * on every run; null when they are no longer active in the company.
   */
  private async loadOwner(schedule: ReportScheduleEntity): Promise<UserEntity | null> {
    const owner = await this.db.findOne<UserEntity>('UserEntity', {
      where: { user_id: schedule.created_by, company_id: schedule.company_id },
      relations: { userRoles: { role: true } },
    });
    if (
      !owner ||
      owner.isActive === false ||
      ['INACTIVE', 'SUSPENDED'].includes(owner.active_status)
    )
      return null;
    return owner;
  }
}
