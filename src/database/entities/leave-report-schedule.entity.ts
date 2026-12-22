import { Column, Entity, Index, JoinColumn, ManyToOne, PrimaryGeneratedColumn } from 'typeorm';
import { SharedEntity } from './shared.entity';
import { CompanyEntity } from './company.entity';
import { UserEntity } from './user.entity';
import { LeaveReportType } from 'src/common/enum';

/** A leave report emailed to recipients on a daily, weekly or monthly schedule. */
@Entity('leave_report_schedules')
@Index('uq_leave_report_schedules_company_type', ['company_id', 'leave_report_type'], {
  unique: true,
  where: '"deleted_at" IS NULL',
})
export class LeaveReportScheduleEntity extends SharedEntity {
  @PrimaryGeneratedColumn('uuid', { name: 'leave_report_schedule_id' })
  leave_report_schedule_id: string;

  @Column({ type: 'uuid' })
  company_id: string;

  @Column({ type: 'varchar', length: 40 })
  leave_report_type: LeaveReportType;

  @Column({ type: 'varchar', length: 150 })
  schedule_name: string;

  /** DAILY | WEEKLY | MONTHLY */
  @Column({ type: 'varchar', length: 10 })
  frequency: string;

  /** Local send time, HH:mm (24h) in `time_zone`. */
  @Column({ type: 'varchar', length: 5 })
  time: string;

  /** IANA time zone, e.g. Asia/Kolkata. */
  @Column({ type: 'varchar', length: 64 })
  time_zone: string;

  @Column({ type: 'varchar', array: true, default: () => "'{}'::varchar[]" })
  recipients: string[];

  @Column({ type: 'varchar', array: true, default: () => "'{}'::varchar[]" })
  cc: string[];

  @Column({ type: 'varchar', length: 200 })
  email_subject: string;

  @Column({ type: 'varchar', length: 1000, nullable: true })
  email_note?: string | null;

  @Column({ type: 'uuid' })
  created_by: string;

  @Column({ type: 'uuid', nullable: true })
  updated_by?: string | null;

  @ManyToOne(() => CompanyEntity, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'company_id', referencedColumnName: 'id' })
  company?: CompanyEntity;

  @ManyToOne(() => UserEntity, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'created_by', referencedColumnName: 'user_id' })
  creator?: UserEntity;

  @ManyToOne(() => UserEntity, { onDelete: 'SET NULL', nullable: true })
  @JoinColumn({ name: 'updated_by', referencedColumnName: 'user_id' })
  updater?: UserEntity | null;
}
