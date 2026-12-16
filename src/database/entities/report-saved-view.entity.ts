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

/** A user's saved report view: filters, chosen columns and table options. */
@Entity('report_saved_views')
@Index('idx_report_saved_views_owner', ['company_id', 'user_id', 'module', 'report_type'])
export class ReportSavedViewEntity extends SharedEntity {
  @PrimaryGeneratedColumn('uuid', { name: 'report_saved_view_id' })
  report_saved_view_id: string;

  @Index('uq_report_saved_views_code', { unique: true })
  @Column({ type: 'varchar', length: 40 })
  report_saved_view_code: string;

  @Index('idx_report_saved_views_company')
  @Column({ type: 'uuid' })
  company_id: string;

  @Column({ type: 'uuid' })
  user_id: string;

  /** Report family, e.g. EXPENSE. */
  @Column({ type: 'varchar', length: 40 })
  module: string;

  @Column({ type: 'varchar', length: 80 })
  report_type: string;

  @Column({ type: 'varchar', length: 100 })
  name: string;

  /** Validated report filters. */
  @Column({ type: 'jsonb', default: () => "'{}'::jsonb" })
  filters: Record<string, unknown>;

  /** Visible column keys in display order; empty means the report default. */
  @Column({ type: 'jsonb', default: () => "'[]'::jsonb" })
  columns: string[];

  @Column({ type: 'boolean', default: false })
  show_column_filters: boolean;

  /** Opened by default for this user and report (at most one). */
  @Column({ type: 'boolean', default: false })
  is_default: boolean;

  @ManyToOne(() => CompanyEntity, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'company_id', referencedColumnName: 'id' })
  company?: CompanyEntity;

  @ManyToOne(() => UserEntity, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'user_id', referencedColumnName: 'user_id' })
  user?: UserEntity;

  @BeforeInsert()
  setCode() {
    if (!this.report_saved_view_code) {
      this.report_saved_view_code = generatePrefixedCode('RPTVIEW', 10);
    }
  }
}
