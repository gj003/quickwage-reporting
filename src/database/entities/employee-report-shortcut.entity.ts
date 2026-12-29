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

/** One user's link to an employee report: whether it's a favourite and when they last ran it. */
@Entity('employee_report_shortcuts')
@Index('uq_employee_report_shortcuts_report', ['company_id', 'user_id', 'report_key'], {
  unique: true,
})
export class EmployeeReportShortcutEntity extends SharedEntity {
  @PrimaryGeneratedColumn('uuid', { name: 'employee_report_shortcut_id' })
  employee_report_shortcut_id: string;

  @Index('uq_employee_report_shortcuts_code', { unique: true })
  @Column({ type: 'varchar', length: 40 })
  employee_report_shortcut_code: string;

  @Index('idx_employee_report_shortcuts_company')
  @Column({ type: 'uuid' })
  company_id: string;

  @Column({ type: 'uuid' })
  user_id: string;

  /** The report's id on the Reports page, e.g. birthday-report or custom-{uuid}. */
  @Column({ type: 'varchar', length: 80 })
  report_key: string;

  @Column({ type: 'boolean', default: false })
  is_favourite: boolean;

  @Column({ type: 'timestamptz', nullable: true })
  last_used_at: Date | null;

  @ManyToOne(() => CompanyEntity, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'company_id', referencedColumnName: 'id' })
  company?: CompanyEntity;

  @ManyToOne(() => UserEntity, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'user_id', referencedColumnName: 'user_id' })
  user?: UserEntity;

  @BeforeInsert()
  setCode() {
    if (!this.employee_report_shortcut_code) {
      this.employee_report_shortcut_code = generatePrefixedCode('EMPSHORT', 10);
    }
  }
}
