import { Column, Entity, Index, PrimaryGeneratedColumn } from 'typeorm';
import { SharedEntity } from 'src/database/entities/shared.entity';
import {
  OvertimeApprovalFlowType,
  OvertimeAttendanceHoursType,
  OvertimeConsideredOnType,
} from 'src/common/enum';

@Entity('overtime_policies')
@Index('idx_overtime_policy_company', ['company_id'])
@Index('idx_overtime_policy_group', ['company_id', 'overtime_policy_id'])
@Index('idx_overtime_policy_group_version', [
  'overtime_policy_id',
  'version_no',
])
export class OvertimePolicyEntity extends SharedEntity {
  @PrimaryGeneratedColumn('uuid')
  overtime_policy_version_id: string;

  // Stable identifier shared by every version of the same policy.
  @Column({ type: 'uuid' })
  overtime_policy_id: string;

  @Column({ type: 'int', default: 1 })
  version_no: number;

  @Column({ type: 'uuid' })
  company_id: string;

  @Column({ type: 'varchar', length: 255 })
  policy_name: string;

  @Column({ type: 'text', nullable: true })
  description?: string | null;

  @Column({ type: 'date' })
  effective_from: string;

  @Column({
    type: 'enum',
    enum: OvertimeConsideredOnType,
    default: OvertimeConsideredOnType.DAILY,
  })
  overtime_considered_on: OvertimeConsideredOnType;

  @Column({
    type: 'enum',
    enum: OvertimeAttendanceHoursType,
    default: OvertimeAttendanceHoursType.EFFECTIVE_HOURS,
  })
  attendance_hours_considered: OvertimeAttendanceHoursType;

  @Column({ type: 'jsonb', nullable: true })
  applicable_days?: Record<string, unknown> | null;

  @Column({ type: 'jsonb', nullable: true })
  holiday_rules?: Record<string, unknown> | null;

  @Column({ type: 'jsonb', nullable: true })
  payout_criteria?: Array<Record<string, unknown>> | null;

  @Column({ type: 'boolean', default: false })
  special_holiday_different_rate: boolean;

  @Column({ type: 'numeric', precision: 5, scale: 2, nullable: true })
  ignore_compensation_less_than_hours?: number | null;

  @Column({ type: 'jsonb', nullable: true })
  consecutive_days_rule?: Record<string, unknown> | null;

  @Column({ type: 'jsonb', nullable: true })
  custom_overtime_events?: Array<Record<string, unknown>> | null;

  @Column({
    type: 'enum',
    enum: OvertimeApprovalFlowType,
    nullable: true,
  })
  approval_flow_type?: OvertimeApprovalFlowType | null;

  @Column({ type: 'uuid' })
  created_by: string;

  @Column({ type: 'boolean', default: false })
  is_archived: boolean;
}
