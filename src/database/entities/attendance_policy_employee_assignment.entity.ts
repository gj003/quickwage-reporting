import { Column, Entity, Index, PrimaryGeneratedColumn } from 'typeorm';
import { SharedEntity } from 'src/database/entities/shared.entity';

@Entity('attendance_policy_employee_assignment')
@Index('idx_attendance_policy_assignment_org_policy', [
  'org_id',
  'attendance_policy_id',
])
@Index('idx_attendance_policy_assignment_employee', ['org_id', 'employee_id'])
export class AttendancePolicyEmployeeAssignmentEntity extends SharedEntity {
  @PrimaryGeneratedColumn('uuid')
  attendance_policy_employee_assignment_id: string;

  @Column({ type: 'uuid' })
  org_id: string;

  @Column({ type: 'uuid' })
  attendance_policy_id: string;

  @Column({ type: 'uuid' })
  employee_id: string;

  @Column({ type: 'varchar', length: 30 })
  assigned_via: string;

  @Column({ type: 'uuid', nullable: true })
  auto_rule_id?: string | null;

  @Column({ type: 'varchar', length: 20, default: 'assigned' })
  status: string;

  @Column({ type: 'timestamptz', default: () => 'CURRENT_TIMESTAMP' })
  readonly assigned_at: Date;
}
