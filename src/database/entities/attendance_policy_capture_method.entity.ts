import { Column, Entity, Index, PrimaryGeneratedColumn } from 'typeorm';
import { SharedEntity } from 'src/database/entities/shared.entity';

@Entity('attendance_policy_capture_method')
@Index('idx_attendance_policy_capture_method_org_policy', [
  'org_id',
  'attendance_policy_id',
])
export class AttendancePolicyCaptureMethodEntity extends SharedEntity {
  @PrimaryGeneratedColumn('uuid')
  attendance_policy_capture_method_id: string;

  @Column({ type: 'uuid' })
  org_id: string;

  @Column({ type: 'uuid' })
  attendance_policy_id: string;

  @Column({ type: 'varchar', length: 100 })
  method_type: string;

  @Column({ type: 'boolean', default: true })
  is_enabled: boolean;

  @Column({ type: 'boolean', default: false })
  is_default: boolean;

  @Column({ type: 'jsonb', nullable: true })
  meta?: Record<string, unknown> | null;
}
