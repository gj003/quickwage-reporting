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

/**
 * A report file generated in the background. The finished file is kept in
 * `file_content` until `expires_at` so the requester can download it after
 * being notified, from any API instance.
 */
@Entity('report_export_jobs')
@Index('idx_report_export_jobs_requester', ['company_id', 'user_id', 'created_at'])
@Index('idx_report_export_jobs_status', ['status', 'updated_at'])
export class ReportExportJobEntity extends SharedEntity {
  @PrimaryGeneratedColumn('uuid', { name: 'report_export_job_id' })
  report_export_job_id: string;

  /** Human-readable reference shown to users, e.g. EXPRPT_0000412093. */
  @Index('uq_report_export_jobs_code', { unique: true })
  @Column({ type: 'varchar', length: 40 })
  report_export_job_code: string;

  @Index('idx_report_export_jobs_company')
  @Column({ type: 'uuid' })
  company_id: string;

  @Column({ type: 'uuid' })
  user_id: string;

  /** Report family, e.g. EXPENSE. */
  @Column({ type: 'varchar', length: 40 })
  module: string;

  @Column({ type: 'varchar', length: 80 })
  report_type: string;

  @Column({ type: 'varchar', length: 200 })
  report_title: string;

  /** pdf | xlsx */
  @Column({ type: 'varchar', length: 10 })
  format: string;

  /** The validated filters the report was run with. */
  @Column({ type: 'jsonb', default: () => "'{}'::jsonb" })
  filters: Record<string, unknown>;

  /** QUEUED | PROCESSING | COMPLETED | FAILED */
  @Column({ type: 'varchar', length: 20, default: 'QUEUED' })
  status: string;

  @Column({ type: 'int', nullable: true })
  row_count?: number | null;

  @Column({ type: 'varchar', length: 255, nullable: true })
  file_name?: string | null;

  @Column({ type: 'varchar', length: 120, nullable: true })
  mime_type?: string | null;

  @Column({ type: 'int', nullable: true })
  file_size?: number | null;

  /** Never selected unless asked for explicitly (downloads only). */
  @Column({ type: 'bytea', nullable: true, select: false })
  file_content?: Buffer | null;

  /** Safe, user-facing failure reason; never raw driver errors. */
  @Column({ type: 'varchar', length: 500, nullable: true })
  error_message?: string | null;

  @Column({ type: 'timestamptz', nullable: true })
  started_at?: Date | null;

  @Column({ type: 'timestamptz', nullable: true })
  completed_at?: Date | null;

  @Column({ type: 'timestamptz', nullable: true })
  expires_at?: Date | null;

  /** Delivery status of the "report ready" notification, when one was sent. */
  @Column({ type: 'varchar', length: 20, nullable: true })
  notification_status?: string | null;

  @ManyToOne(() => CompanyEntity, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'company_id', referencedColumnName: 'id' })
  company?: CompanyEntity;

  @ManyToOne(() => UserEntity, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'user_id', referencedColumnName: 'user_id' })
  user?: UserEntity;

  @BeforeInsert()
  setCode() {
    if (!this.report_export_job_code) {
      this.report_export_job_code = generatePrefixedCode('EXPRPT', 10);
    }
  }
}
