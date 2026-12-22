import { Injectable } from '@nestjs/common';
import { DatabaseService } from 'src/database/database.service';
import { LeaveReportScheduleEntity } from 'src/database/entities/leave-report-schedule.entity';
import type { LeaveReportType } from '../leave-report.controller';
import type { UpsertLeaveScheduleDTO } from '../dto/leave-schedule.dto';

const COLLECTION = 'LeaveReportScheduleEntity';

@Injectable()
export class LeaveScheduleService {
  constructor(private readonly _db: DatabaseService) {}

  async upsert(
    companyId: string,
    loginUserId: string,
    type: LeaveReportType,
    dto: UpsertLeaveScheduleDTO,
  ): Promise<LeaveReportScheduleEntity> {
    const existing = await this._db.findOne<LeaveReportScheduleEntity>(COLLECTION, {
      where: { company_id: companyId, leave_report_type: type },
    });

    const payload: Partial<LeaveReportScheduleEntity> = {
      company_id: companyId,
      leave_report_type: type,
      schedule_name: dto.schedule_name,
      frequency: dto.frequency,
      time: dto.time,
      time_zone: dto.time_zone,
      recipients: dto.recipients,
      cc: dto.cc ?? [],
      email_subject: dto.email_subject,
      email_note: dto.email_note ?? null,
    };

    if (existing) {
      return (await this._db.updateOne<LeaveReportScheduleEntity>(
        COLLECTION,
        { where: { leave_report_schedule_id: existing.leave_report_schedule_id } },
        { ...payload, updated_by: loginUserId },
      )) as LeaveReportScheduleEntity;
    }

    return this._db.create<LeaveReportScheduleEntity>(COLLECTION, {
      ...payload,
      created_by: loginUserId,
    });
  }

  async get(companyId: string, type: LeaveReportType): Promise<LeaveReportScheduleEntity | null> {
    return (
      (await this._db.findOne<LeaveReportScheduleEntity>(COLLECTION, {
        where: { company_id: companyId, leave_report_type: type },
      })) ?? null
    );
  }
}
