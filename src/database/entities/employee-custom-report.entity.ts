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

/** An employee report a user built: chosen columns, conditions and grouping. */
@Entity('employee_custom_reports')
@Index('idx_employee_custom_reports_owner', ['company_id', 'user_id'])
@Index('idx_employee_custom_reports_visibility', ['company_id', 'visibility'])
export class EmployeeCustomReportEntity extends SharedEntity {
  @PrimaryGeneratedColumn('uuid', { name: 'employee_custom_report_id' })
  employee_custom_report_id: string;

  @Index('uq_employee_custom_reports_code', { unique: true })
  @Column({ type: 'varchar', length: 40 })
  employee_custom_report_code: string;

  @Index('idx_employee_custom_reports_company')
  @Column({ type: 'uuid' })
  company_id: string;

  /** The owner: the only user who can change or delete the report. */
  @Column({ type: 'uuid' })
  user_id: string;

  @Column({ type: 'varchar', length: 80 })
  name: string;

  @Column({ type: 'varchar', length: 500, default: '' })
  description: string;

  /** Section of the report catalog the report is listed under. */
  @Column({ type: 'varchar', length: 60 })
  category: string;

  /** PRIVATE (owner only) or COMPANY (everyone who can run employee reports). */
  @Column({ type: 'varchar', length: 20, default: 'PRIVATE' })
  visibility: string;

  /** Field keys in display order. */
  @Column({ type: 'jsonb' })
  columns: string[];

  /** Validated conditions: `{ field, operator, value? }`. */
  @Column({ type: 'jsonb', default: () => "'[]'::jsonb" })
  conditions: Record<string, unknown>[];

  /** How conditions combine: ALL or ANY. */
  @Column({ type: 'varchar', length: 10, default: 'ALL' })
  match_mode: string;

  /** Overrides match_mode when set, e.g. "(1 AND 2) OR 3"; numbers are positions in conditions. */
  @Column({ type: 'varchar', length: 500, nullable: true })
  formula: string | null;

  /** Up to two field keys. */
  @Column({ type: 'jsonb', default: () => "'[]'::jsonb" })
  group_by: string[];

  @ManyToOne(() => CompanyEntity, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'company_id', referencedColumnName: 'id' })
  company?: CompanyEntity;

  @ManyToOne(() => UserEntity, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'user_id', referencedColumnName: 'user_id' })
  user?: UserEntity;

  @BeforeInsert()
  setCode() {
    if (!this.employee_custom_report_code) {
      this.employee_custom_report_code = generatePrefixedCode('EMPRPT', 10);
    }
  }
}
