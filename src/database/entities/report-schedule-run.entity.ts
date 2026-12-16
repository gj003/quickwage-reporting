import { Column, Entity, Index, JoinColumn, ManyToOne, PrimaryGeneratedColumn } from 'typeorm';
import { SharedEntity } from './shared.entity';
import { CompanyEntity } from './company.entity';
import { ReportScheduleEntity } from './report-schedule.entity';

/** One delivery attempt of a report schedule (shown under View Logs). */
@Entity('report_schedule_runs')
@Index('idx_report_schedule_runs_schedule', ['report_schedule_id', 'created_at'])
export class ReportScheduleRunEntity extends SharedEntity {
  @PrimaryGeneratedColumn('uuid', { name: 'report_schedule_run_id' })
  report_schedule_run_id: string;

  @Index('idx_report_schedule_runs_company')
  @Column({ type: 'uuid' })
  company_id: string;

  @Column({ type: 'uuid' })
  report_schedule_id: string;

  /** RUNNING | SENT | FAILED | SKIPPED */
  @Column({ type: 'varchar', length: 20, default: 'RUNNING' })
  status: string;

  /** The slot this run was for (the schedule's next_run_at when claimed). */
  @Column({ type: 'timestamptz' })
  scheduled_for: Date;

  @Column({ type: 'timestamptz', nullable: true })
  completed_at?: Date | null;

  @Column({ type: 'int', nullable: true })
  row_count?: number | null;

  @Column({ type: 'int', nullable: true })
  recipient_count?: number | null;

  /** Safe, user-facing reason; never raw errors or addresses. */
  @Column({ type: 'varchar', length: 500, nullable: true })
  error_message?: string | null;

  @ManyToOne(() => CompanyEntity, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'company_id', referencedColumnName: 'id' })
  company?: CompanyEntity;

  @ManyToOne(() => ReportScheduleEntity, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'report_schedule_id', referencedColumnName: 'report_schedule_id' })
  schedule?: ReportScheduleEntity;
}
