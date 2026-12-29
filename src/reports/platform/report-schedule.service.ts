import { BadRequestException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { ILike, In, type FindOptionsWhere } from 'typeorm';
import { DatabaseService } from 'src/database/database.service';
import type { ReportScheduleEntity } from 'src/database/entities/report-schedule.entity';
import type { ReportScheduleRunEntity } from 'src/database/entities/report-schedule-run.entity';
import type { UserEntity } from 'src/database/entities/user.entity';
import { ReportExportFormat } from './dto/report-export-job.dto';
import type { ReportProvider, ReportRequester, ReportTypeInfo } from './dto/report-platform.dto';
import {
  REPORT_SCHEDULE_LIMITS,
  ReportScheduleFrequency,
  ReportScheduleStatus,
  type CreateReportScheduleDTO,
  type ReportScheduleDTO,
  type ReportScheduleListRequestDTO,
  type ReportScheduleLogsDTO,
  type ReportScheduleOptionsDTO,
  type ReportScheduleRecipientDTO,
  type ReportScheduleRecipientRequestDTO,
  type ReportScheduleRunListRequestDTO,
  type ReportScheduleTiming,
  type UpdateReportScheduleDTO,
} from './dto/report-schedule.dto';
import { DEFAULT_BUSINESS_TIME_ZONE } from 'src/common/utility';
import { findReport } from './report-provider.registry';
import { ReportSavedViewService } from './report-saved-view.service';
import {
  WEEKDAYS,
  dayOfMonthOptions,
  nextRunAt,
  scheduleSummary,
  timeOptions,
  timeZoneOptions,
  weekOfMonthOptions,
} from './report-schedule.timing';

const SCHEDULES = 'ReportScheduleEntity';
const RUNS = 'ReportScheduleRunEntity';
const USERS = 'UserEntity';
const INACTIVE_STATUSES = ['INACTIVE', 'SUSPENDED'];
const DEFAULT_SUBJECT = 'Email report scheduled';
const escapeLike = (value: string) => value.replace(/[\\%_]/g, (ch) => `\\${ch}`);
const FREQUENCY_LABELS: Record<ReportScheduleFrequency, string> = {
  DAILY: 'Daily',
  WEEKLY: 'Weekly',
  MONTHLY: 'Monthly',
};

/** What a report without its own list offers. */
const ALL_FORMATS = [ReportExportFormat.XLSX, ReportExportFormat.PDF] as string[];
/** Every format, in dropdown order (text only for reports that list it). */
const KNOWN_FORMATS = [...ALL_FORMATS, ReportExportFormat.TXT] as string[];
const FORMAT_LABELS: Record<string, string> = { xlsx: 'Excel (XLSX)', pdf: 'PDF', txt: 'Text' };

/** 400 unless the report offers the format (reports without a list offer all). */
function assertFormat(report: ReportTypeInfo, format: string) {
  const offered = (report.formats ?? ALL_FORMATS) as string[];
  if (!offered.includes(format))
    throw new BadRequestException(`${report.title} can be sent as: ${offered.join(', ')}.`);
}

const fullName = (user?: { user_info?: { first_name?: string; last_name?: string } | null }) =>
  `${user?.user_info?.first_name ?? ''} ${user?.user_info?.last_name ?? ''}`.trim();

/** Scheduled email delivery of any module's reports ("Schedule" on the report page). */
@Injectable()
export class ReportScheduleService {
  private readonly logger = new Logger(ReportScheduleService.name);

  constructor(
    private readonly db: DatabaseService,
    private readonly views: ReportSavedViewService,
  ) {}

  /** Everything the "Create a Schedule" panel offers. */
  options(provider: ReportProvider): ReportScheduleOptionsDTO {
    return {
      reports: provider
        .reports()
        .filter((report) => report.schedulable !== false)
        .map((report) => ({
          report_type: report.type,
          title: report.title,
          description: report.description,
          default_schedule_name: `${report.title} - Daily`,
          formats: [...(report.formats ?? ALL_FORMATS)],
        }))
        .sort((a, b) => a.title.localeCompare(b.title)),
      frequencies: Object.values(ReportScheduleFrequency).map((value) => ({
        value,
        label: FREQUENCY_LABELS[value],
      })),
      times: timeOptions(),
      time_zones: timeZoneOptions(),
      days_of_week: WEEKDAYS.map((label, value) => ({ value, label })),
      days_of_month: dayOfMonthOptions(),
      weeks_of_month: weekOfMonthOptions(),
      // Every format a schedulable report offers; each report lists its own.
      formats: KNOWN_FORMATS.filter((format) =>
        provider
          .reports()
          .some(
            (report) =>
              report.schedulable !== false && (report.formats ?? ALL_FORMATS).includes(format),
          ),
      ).map((value) => ({ value, label: FORMAT_LABELS[value] })),
      limits: REPORT_SCHEDULE_LIMITS,
      defaults: {
        frequency: ReportScheduleFrequency.DAILY,
        run_time: '00:00',
        time_zone: process.env.REPORT_TIME_ZONE || DEFAULT_BUSINESS_TIME_ZONE,
        format: ReportExportFormat.XLSX,
        email_subject: DEFAULT_SUBJECT,
        day_of_week: 1,
        days_of_week: [1],
        week_of_month: 1,
        day_of_month: 1,
      },
    };
  }

  /** Active employees of the requester's company, for Recipients / CC. */
  async recipients(companyId: string, dto: ReportScheduleRecipientRequestDTO) {
    const qb = this.db
      .createQueryBuilder(USERS, 'u')
      .leftJoin('u.user_info', 'ui')
      .where('u.company_id = :companyId', { companyId })
      .andWhere('u.isActive = true')
      .andWhere('(u.active_status IS NULL OR u.active_status NOT IN (:...inactive))', {
        inactive: INACTIVE_STATUSES,
      });
    const search = dto.search?.trim();
    if (search) {
      qb.andWhere(
        "(u.emp_id ILIKE :search OR u.email ILIKE :search OR CONCAT_WS(' ', ui.first_name, ui.last_name) ILIKE :search)",
        { search: `%${escapeLike(search)}%` },
      );
    }
    const [rows, total] = await Promise.all([
      qb
        .clone()
        .select([
          'u.user_id AS user_id',
          'u.emp_id AS employee_number',
          'u.email AS email',
          "TRIM(CONCAT_WS(' ', ui.first_name, ui.last_name)) AS name",
        ])
        .orderBy('name', 'ASC')
        .addOrderBy('u.user_id', 'ASC')
        .offset((dto.page - 1) * dto.limit)
        .limit(dto.limit)
        .getRawMany<ReportScheduleRecipientDTO>(),
      qb.getCount(),
    ]);
    return {
      list: rows.map((row) => ({
        user_id: row.user_id,
        employee_number: row.employee_number ?? '',
        name: row.name,
        email: row.email ?? null,
      })),
      total,
      page: dto.page,
      limit: dto.limit,
      pages: Math.max(1, Math.ceil(total / dto.limit)),
    };
  }

  async list(
    provider: ReportProvider,
    requester: ReportRequester,
    dto: ReportScheduleListRequestDTO,
  ) {
    const base: FindOptionsWhere<ReportScheduleEntity> = {
      ...this.ownerWhere(provider, requester),
      ...(dto.report_type ? { report_type: dto.report_type } : {}),
      ...(dto.frequency ? { frequency: dto.frequency } : {}),
      ...(dto.status ? { status: dto.status } : {}),
    };
    const search = dto.search?.trim();
    const pattern = search ? ILike(`%${escapeLike(search)}%`) : undefined;
    const where = pattern
      ? [
          { ...base, name: pattern },
          { ...base, report_title: pattern },
        ]
      : base;
    const [schedules, total] = await Promise.all([
      this.db.find<ReportScheduleEntity>(SCHEDULES, {
        where,
        order: { created_at: 'DESC' },
        skip: (dto.page - 1) * dto.limit,
        take: dto.limit,
      }),
      this.db.count<ReportScheduleEntity>(SCHEDULES, { where }),
    ]);
    const people = await this.people(
      requester.company_id,
      schedules.flatMap((s) => [...s.recipient_user_ids, ...s.cc_user_ids]),
    );
    return {
      list: schedules.map((schedule) => this.toDTO(schedule, people)),
      total,
      page: dto.page,
      limit: dto.limit,
      pages: Math.max(1, Math.ceil(total / dto.limit)),
    };
  }

  async get(
    provider: ReportProvider,
    requester: ReportRequester,
    id: string,
  ): Promise<ReportScheduleDTO> {
    return this.withPeople(requester.company_id, await this.findOwned(provider, requester, id));
  }

  async create(
    provider: ReportProvider,
    requester: ReportRequester,
    dto: CreateReportScheduleDTO,
  ): Promise<ReportScheduleDTO> {
    const report = await findReport(provider, dto.report_type, requester);
    if (report.schedulable === false)
      throw new BadRequestException(`${report.title} cannot be scheduled; download it instead.`);
    assertFormat(report, dto.format ?? ReportExportFormat.XLSX);
    let filters = dto.filters;
    let columns = dto.columns;
    if (dto.report_saved_view_id) {
      const view = await this.views.findOwned(provider, requester, dto.report_saved_view_id);
      if (view.report_type !== dto.report_type)
        throw new BadRequestException('The saved view belongs to a different report.');
      filters ??= view.filters;
      columns ??= view.columns;
    }
    const selection = await provider.validateSelection(
      dto.report_type,
      filters ?? {},
      columns,
      requester,
    );
    const timing = this.timing(dto);
    await this.assertRecipients(requester.company_id, dto.recipient_user_ids, dto.cc_user_ids);

    const now = new Date();
    const schedule = await this.db.create<ReportScheduleEntity>(SCHEDULES, {
      company_id: requester.company_id,
      created_by: requester.user_id,
      updated_by: requester.user_id,
      last_modified_at: now,
      module: provider.module,
      report_type: dto.report_type,
      report_title: report.title,
      name: dto.name.trim(),
      ...timing,
      recipient_user_ids: [...new Set(dto.recipient_user_ids)],
      cc_user_ids: [...new Set(dto.cc_user_ids ?? [])],
      email_subject: dto.email_subject.trim(),
      email_note: dto.email_note?.trim() || null,
      format: dto.format ?? ReportExportFormat.XLSX,
      filters: selection.filters,
      columns: selection.columns,
      report_saved_view_id: dto.report_saved_view_id ?? null,
      status: ReportScheduleStatus.ACTIVE,
      next_run_at: nextRunAt(timing, now),
    });
    this.log('report_schedule.created', schedule);
    return this.withPeople(requester.company_id, schedule);
  }

  async update(
    provider: ReportProvider,
    requester: ReportRequester,
    id: string,
    dto: UpdateReportScheduleDTO,
  ): Promise<ReportScheduleDTO> {
    const current = await this.findOwned(provider, requester, id);
    const type = current.report_type;
    const patch: Partial<ReportScheduleEntity> = {};

    if (dto.name !== undefined) patch.name = dto.name.trim();
    if (dto.email_subject !== undefined) patch.email_subject = dto.email_subject.trim();
    if (dto.email_note !== undefined) patch.email_note = dto.email_note.trim() || null;
    if (dto.format !== undefined) {
      assertFormat(await findReport(provider, type, requester), dto.format);
      patch.format = dto.format;
    }

    let filters = dto.filters;
    let columns = dto.columns;
    if (dto.report_saved_view_id !== undefined) {
      const view = await this.views.findOwned(provider, requester, dto.report_saved_view_id);
      if (view.report_type !== type)
        throw new BadRequestException('The saved view belongs to a different report.');
      filters ??= view.filters;
      columns ??= view.columns;
      patch.report_saved_view_id = view.report_saved_view_id;
    }
    if (filters !== undefined || columns !== undefined) {
      const selection = await provider.validateSelection(
        type,
        filters ?? current.filters,
        columns ?? current.columns,
        requester,
      );
      if (filters !== undefined) patch.filters = selection.filters;
      if (columns !== undefined) patch.columns = selection.columns;
    }

    if (dto.recipient_user_ids !== undefined || dto.cc_user_ids !== undefined) {
      const recipients = dto.recipient_user_ids ?? current.recipient_user_ids;
      const cc = dto.cc_user_ids ?? current.cc_user_ids;
      await this.assertRecipients(requester.company_id, recipients, cc);
      patch.recipient_user_ids = [...new Set(recipients)];
      patch.cc_user_ids = [...new Set(cc)];
    }

    const timingChanged = [
      'frequency',
      'run_time',
      'time_zone',
      'day_of_week',
      'days_of_week',
      'week_of_month',
      'day_of_month',
    ].some((key) => dto[key as keyof UpdateReportScheduleDTO] !== undefined);
    const resumed =
      dto.status === ReportScheduleStatus.ACTIVE && current.status !== ReportScheduleStatus.ACTIVE;
    if (dto.status !== undefined) patch.status = dto.status;
    if (timingChanged || resumed) {
      // A monthly "Custom Date" replaces "First … Last <day>" and vice versa.
      const monthlyByDate = dto.day_of_month !== undefined && dto.week_of_month === undefined;
      const monthlyByWeek = dto.week_of_month !== undefined && dto.day_of_month === undefined;
      const timing = this.timing({
        frequency: dto.frequency ?? current.frequency,
        run_time: dto.run_time ?? current.run_time,
        time_zone: dto.time_zone ?? current.time_zone,
        day_of_week: dto.day_of_week ?? current.day_of_week ?? undefined,
        // A single day_of_week replaces a stored multi-day weekly selection.
        days_of_week:
          dto.days_of_week ??
          (dto.day_of_week !== undefined ? undefined : (current.days_of_week ?? undefined)),
        week_of_month: monthlyByDate
          ? undefined
          : (dto.week_of_month ?? current.week_of_month ?? undefined),
        day_of_month: monthlyByWeek
          ? undefined
          : (dto.day_of_month ?? current.day_of_month ?? undefined),
      });
      Object.assign(patch, timing, { next_run_at: nextRunAt(timing, new Date()) });
    }

    patch.updated_by = requester.user_id;
    patch.last_modified_at = new Date();
    const updated = await this.db.updateOne<ReportScheduleEntity>(
      SCHEDULES,
      { where: { report_schedule_id: id, company_id: requester.company_id } },
      patch,
    );
    this.log('report_schedule.updated', updated ?? current, { fields: Object.keys(patch) });
    return this.withPeople(requester.company_id, updated ?? current);
  }

  /** Soft delete: the schedule stops and disappears from the list. */
  async remove(provider: ReportProvider, requester: ReportRequester, id: string) {
    const schedule = await this.findOwned(provider, requester, id);
    await this.db.softDelete<ReportScheduleEntity>(SCHEDULES, {
      report_schedule_id: id,
      ...this.ownerWhere(provider, requester),
    });
    this.log('report_schedule.deleted', schedule);
    return { report_schedule_id: id, deleted: true };
  }

  /** "View Logs": next trigger, last modification, creation and the delivery history. */
  async logs(
    provider: ReportProvider,
    requester: ReportRequester,
    id: string,
    dto: ReportScheduleRunListRequestDTO,
  ): Promise<ReportScheduleLogsDTO> {
    const schedule = await this.findOwned(provider, requester, id);
    const where: FindOptionsWhere<ReportScheduleRunEntity> = {
      report_schedule_id: id,
      company_id: requester.company_id,
      ...(dto.status ? { status: dto.status } : {}),
    };
    const [runs, total, people] = await Promise.all([
      this.db.find<ReportScheduleRunEntity>(RUNS, {
        where,
        order: { created_at: 'DESC' },
        skip: (dto.page - 1) * dto.limit,
        take: dto.limit,
      }),
      this.db.count<ReportScheduleRunEntity>(RUNS, { where }),
      this.people(requester.company_id, [schedule.created_by, schedule.updated_by ?? '']),
    ]);
    return {
      report_schedule_id: schedule.report_schedule_id,
      name: schedule.name,
      next_trigger_at:
        schedule.status === ReportScheduleStatus.ACTIVE ? (schedule.next_run_at ?? null) : null,
      last_modified_at: schedule.last_modified_at ?? schedule.created_at,
      last_modified_by: people.get(schedule.updated_by ?? schedule.created_by)?.name ?? null,
      created_at: schedule.created_at,
      created_by: people.get(schedule.created_by)?.name ?? null,
      list: runs.map((run) => ({
        report_schedule_run_id: run.report_schedule_run_id,
        status: run.status,
        scheduled_for: run.scheduled_for,
        completed_at: run.completed_at ?? null,
        row_count: run.row_count ?? null,
        recipient_count: run.recipient_count ?? null,
        error_message: run.error_message ?? null,
      })),
      total,
      page: dto.page,
      limit: dto.limit,
      pages: Math.max(1, Math.ceil(total / dto.limit)),
    };
  }

  // --- internals ------------------------------------------------------------------

  /** Validates the frequency-specific fields and returns the stored timing. */
  private timing(input: Partial<ReportScheduleTiming>): Required<ReportScheduleTiming> {
    const frequency = input.frequency as ReportScheduleFrequency;
    const weekly = frequency === ReportScheduleFrequency.WEEKLY;
    const monthly = frequency === ReportScheduleFrequency.MONTHLY;
    const days = input.days_of_week?.length
      ? [...new Set(input.days_of_week)].sort((a, b) => a - b)
      : null;
    if (weekly && !days && input.day_of_week == null)
      throw new BadRequestException(
        'days_of_week (or day_of_week) is required for a weekly schedule.',
      );
    const byWeek = monthly && input.week_of_month != null;
    if (byWeek && input.day_of_week == null)
      throw new BadRequestException(
        'day_of_week is required with week_of_month (e.g. the first Monday).',
      );
    if (byWeek && input.day_of_month != null)
      throw new BadRequestException(
        'Use either week_of_month with day_of_week, or day_of_month, not both.',
      );
    if (monthly && !byWeek && input.day_of_month == null)
      throw new BadRequestException(
        'day_of_month (Custom Date) or week_of_month with day_of_week is required for a monthly schedule.',
      );
    return {
      frequency,
      run_time: input.run_time!,
      time_zone: input.time_zone!,
      day_of_week: weekly ? (days?.[0] ?? input.day_of_week!) : byWeek ? input.day_of_week! : null,
      days_of_week: weekly ? (days ?? [input.day_of_week!]) : null,
      week_of_month: byWeek ? input.week_of_month! : null,
      day_of_month: monthly && !byWeek ? input.day_of_month! : null,
    } as Required<ReportScheduleTiming>;
  }

  /** Recipients must be active employees of the same company. */
  private async assertRecipients(companyId: string, recipients: string[], cc: string[] = []) {
    const ids = [...new Set([...recipients, ...cc])];
    const found = await this.people(companyId, ids, true);
    const missing = ids.filter((id) => !found.has(id));
    if (missing.length)
      throw new BadRequestException(
        `${missing.length} recipient(s) are not active employees of your company.`,
      );
  }

  /** user_id -> { name, email, employee_number } for users of the company. */
  async people(companyId: string, ids: string[], activeOnly = false) {
    const unique = [...new Set(ids.filter(Boolean))];
    const map = new Map<string, ReportScheduleRecipientDTO>();
    if (!unique.length) return map;
    const users = await this.db.find<UserEntity>(USERS, {
      where: {
        company_id: companyId,
        user_id: In(unique),
        ...(activeOnly ? { isActive: true } : {}),
      },
      relations: { user_info: true },
    });
    for (const user of users) {
      if (activeOnly && INACTIVE_STATUSES.includes(user.active_status)) continue;
      map.set(user.user_id, {
        user_id: user.user_id,
        employee_number: user.emp_id ?? '',
        name: fullName(user as never),
        email: user.email ?? null,
      });
    }
    return map;
  }

  private ownerWhere(provider: ReportProvider, requester: ReportRequester) {
    return {
      company_id: requester.company_id,
      created_by: requester.user_id,
      module: provider.module,
    };
  }

  private async findOwned(provider: ReportProvider, requester: ReportRequester, id: string) {
    const schedule = await this.db.findOne<ReportScheduleEntity>(SCHEDULES, {
      where: { report_schedule_id: id, ...this.ownerWhere(provider, requester) },
    });
    if (!schedule) throw new NotFoundException('Report schedule not found.');
    return schedule;
  }

  private async withPeople(companyId: string, schedule: ReportScheduleEntity) {
    const people = await this.people(companyId, [
      ...schedule.recipient_user_ids,
      ...schedule.cc_user_ids,
    ]);
    return this.toDTO(schedule, people);
  }

  toDTO(
    schedule: ReportScheduleEntity,
    people: Map<string, ReportScheduleRecipientDTO>,
  ): ReportScheduleDTO {
    const person = (user_id: string): ReportScheduleRecipientDTO =>
      people.get(user_id) ?? { user_id, employee_number: '', name: '', email: null };
    const active = schedule.status === ReportScheduleStatus.ACTIVE;
    return {
      report_schedule_id: schedule.report_schedule_id,
      report_schedule_code: schedule.report_schedule_code,
      report_type: schedule.report_type,
      report_title: schedule.report_title,
      name: schedule.name,
      frequency: schedule.frequency,
      run_time: schedule.run_time,
      time_zone: schedule.time_zone,
      day_of_week: schedule.day_of_week ?? null,
      days_of_week:
        schedule.frequency === ReportScheduleFrequency.WEEKLY
          ? (schedule.days_of_week ??
            (schedule.day_of_week != null ? [schedule.day_of_week] : null))
          : null,
      week_of_month: schedule.week_of_month ?? null,
      day_of_month: schedule.day_of_month ?? null,
      summary: active
        ? scheduleSummary(schedule, schedule.next_run_at)
        : 'This schedule is paused.',
      recipients: schedule.recipient_user_ids.map(person),
      cc: schedule.cc_user_ids.map(person),
      email_subject: schedule.email_subject,
      email_note: schedule.email_note ?? null,
      format: schedule.format,
      filters: schedule.filters ?? {},
      columns: schedule.columns ?? [],
      report_saved_view_id: schedule.report_saved_view_id ?? null,
      status: schedule.status,
      next_run_at: active ? (schedule.next_run_at ?? null) : null,
      last_run_at: schedule.last_run_at ?? null,
      last_run_status: schedule.last_run_status ?? null,
      created_at: schedule.created_at,
      updated_at: schedule.updated_at,
    };
  }

  private log(event: string, schedule: ReportScheduleEntity, extra: Record<string, unknown> = {}) {
    this.logger.log(
      {
        event,
        report_schedule_id: schedule.report_schedule_id,
        module: schedule.module,
        report_type: schedule.report_type,
        frequency: schedule.frequency,
        company_id: schedule.company_id,
        user_id: schedule.created_by,
        recipients: schedule.recipient_user_ids.length + schedule.cc_user_ids.length,
        ...extra,
      },
      'Report schedule changed',
    );
  }
}
