import { Column, Entity, Index, PrimaryGeneratedColumn } from 'typeorm';
import { SharedEntity } from 'src/database/entities/shared.entity';

@Entity('attendance_policy_auto_rule')
@Index('idx_attendance_policy_auto_rule_org_policy', [
  'org_id',
  'attendance_policy_id',
])
@Index(
  'uq_attendance_policy_auto_rule_org_code',
  ['org_id', 'auto_rule_code'],
  { unique: true },
)
@Index(
  'uq_attendance_policy_auto_rule_priority',
  ['org_id', 'attendance_policy_id', 'priority'],
  { unique: true },
)
export class AttendancePolicyAutoRuleEntity extends SharedEntity {
  @PrimaryGeneratedColumn('uuid')
  attendance_policy_auto_rule_id: string;

  @Column({ type: 'uuid' })
  org_id: string;

  @Column({ type: 'uuid' })
  attendance_policy_id: string;

  @Column({ type: 'varchar', length: 32 })
  auto_rule_code: string;

  @Column({ type: 'varchar', length: 255 })
  rule_name: string;

  @Column({ type: 'int' })
  priority: number;

  @Column({ type: 'varchar', length: 20, default: 'active' })
  status: string;

  @Column({ type: 'boolean', default: true })
  is_enabled: boolean;

  @Column({ type: 'jsonb', default: () => "'{}'::jsonb" })
  criteria: Record<string, unknown>;

  @Column({ type: 'text', nullable: true })
  auto_assign_note?: string | null;
}
