import {
  BeforeInsert,
  Column,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
} from 'typeorm';
import { generatePrefixedCode } from 'src/common/utility';
import { SharedEntity } from './shared.entity';
import { CompanyEntity } from './company.entity';
import { UserEntity } from './user.entity';

/** A report emailed to recipients on a daily, weekly or monthly schedule. */
@Entity('report_schedules')
@Index('idx_report_schedules_due', ['status', 'next_run_at'])
@Index('idx_report_schedules_owner', ['company_id', 'created_by'])
export class ReportScheduleEntity extends SharedEntity {
  @PrimaryGeneratedColumn('uuid', { name: 'report_schedule_id' })
  report_schedule_id: string;

  @Index('uq_report_schedules_code', { unique: true })
  @Column({ type: 'varchar', length: 40 })
  report_schedule_code: string;

  @Index('idx_report_schedules_company')
  @Column({ type: 'uuid' })
  company_id: string;

  /** Owner; the report runs with this user's access, re-checked on every run. */
  @Column({ type: 'uuid' })
  created_by: string;

  @Column({ type: 'uuid', nullable: true })
  updated_by?: string | null;

  /**
   * When a user last changed the schedule (View Logs). Distinct from the
   * ORM-managed updated_at, which also moves when the scheduler books a run.
   */
  @Column({ type: 'timestamptz', nullable: true })
  last_modified_at?: Date | null;

  @Column({ type: 'varchar', length: 40 })
  module: string;

  @Column({ type: 'varchar', length: 80 })
  report_type: string;

  @Column({ type: 'varchar', length: 200 })
  report_title: string;

  @Column({ type: 'varchar', length: 150 })
  name: string;

  /** DAILY | WEEKLY | MONTHLY */
  @Column({ type: 'varchar', length: 10 })
  frequency: string;

  /** Local send time, HH:mm (24h) in `time_zone`. */
  @Column({ type: 'varchar', length: 5 })
  run_time: string;

  /** IANA time zone, e.g. Asia/Kolkata. */
  @Column({ type: 'varchar', length: 64 })
  time_zone: string;

  /** 0 = Sunday ... 6 = Saturday (WEEKLY). */
  @Column({ type: 'int', nullable: true })
  day_of_week?: number | null;

  /** WEEKLY on several days (0 = Sunday ... 6 = Saturday); null = day_of_week only. */
  @Column({ type: 'jsonb', nullable: true })
  days_of_week?: number[] | null;

  /** MONTHLY on the nth day_of_week: 1-4, or 5 = last; null = day_of_month. */
  @Column({ type: 'int', nullable: true })
  week_of_month?: number | null;

  /** 1-31; short months use their last day (MONTHLY). */
  @Column({ type: 'int', nullable: true })
  day_of_month?: number | null;

  @Column({ type: 'jsonb', default: () => "'[]'::jsonb" })
  recipient_user_ids: string[];

  @Column({ type: 'jsonb', default: () => "'[]'::jsonb" })
  cc_user_ids: string[];

  @Column({ type: 'varchar', length: 50 })
  email_subject: string;

  @Column({ type: 'varchar', length: 250, nullable: true })
  email_note?: string | null;

  /** pdf | xlsx */
  @Column({ type: 'varchar', length: 10, default: 'xlsx' })
  format: string;

  @Column({ type: 'jsonb', default: () => "'{}'::jsonb" })
  filters: Record<string, unknown>;

  /** Column keys in file order; empty means all columns. */
  @Column({ type: 'jsonb', default: () => "'[]'::jsonb" })
  columns: string[];

  /** The saved view the schedule was created from, if any (values are copied). */
  @Column({ type: 'uuid', nullable: true })
  report_saved_view_id?: string | null;

  /** ACTIVE | PAUSED */
  @Column({ type: 'varchar', length: 20, default: 'ACTIVE' })
  status: string;

  @Column({ type: 'timestamptz', nullable: true })
  next_run_at?: Date | null;

  @Column({ type: 'timestamptz', nullable: true })
  last_run_at?: Date | null;

  /** SENT | FAILED | SKIPPED */
  @Column({ type: 'varchar', length: 20, nullable: true })
  last_run_status?: string | null;

  @ManyToOne(() => CompanyEntity, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'company_id', referencedColumnName: 'id' })
  company?: CompanyEntity;

  @ManyToOne(() => UserEntity, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'created_by', referencedColumnName: 'user_id' })
  creator?: UserEntity;

  @ManyToOne(() => UserEntity, { onDelete: 'SET NULL', nullable: true })
  @JoinColumn({ name: 'updated_by', referencedColumnName: 'user_id' })
  updater?: UserEntity | null;

  @BeforeInsert()
  setCode() {
    if (!this.report_schedule_code) {
      this.report_schedule_code = generatePrefixedCode('RPTSCH', 10);
    }
  }
}
