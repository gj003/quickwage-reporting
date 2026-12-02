import { Column, Entity, Index, PrimaryGeneratedColumn } from 'typeorm';
import { SharedEntity } from 'src/database/entities/shared.entity';

@Entity('attendance_policy_work_mode_config')
@Index('idx_attendance_policy_workmode_org_policy', [
  'org_id',
  'attendance_policy_id',
])
export class AttendancePolicyWorkModeConfigEntity extends SharedEntity {
  @PrimaryGeneratedColumn('uuid')
  attendance_policy_work_mode_config_id: string;

  @Column({ type: 'uuid' })
  org_id: string;

  @Column({ type: 'uuid' })
  attendance_policy_id: string;

  @Column({ type: 'boolean', default: false })
  wfh_enabled: boolean;
  @Column({ type: 'int', nullable: true })
  max_wfh_days_per_month?: number | null;
  @Column({ type: 'int', nullable: true })
  advance_notice_hours?: number | null;
  @Column({ type: 'varchar', length: 100, nullable: true })
  wfh_approval_workflow?: string | null;
  @Column({ type: 'boolean', default: false })
  wfh_requires_approval: boolean;
  @Column({ type: 'jsonb', default: () => "'[]'::jsonb" })
  wfh_allowed_capture_methods: string[];

  @Column({ type: 'boolean', default: false })
  on_duty_enabled: boolean;
  @Column({ type: 'boolean', default: false })
  field_work_enabled: boolean;
  @Column({ type: 'boolean', default: false })
  location_tracking_enabled: boolean;
  @Column({ type: 'int', nullable: true })
  reporting_interval_minutes?: number | null;
  @Column({ type: 'jsonb', default: () => "'[]'::jsonb" })
  on_duty_allowed_capture_methods: string[];

  @Column({ type: 'boolean', default: false })
  remote_work_enabled: boolean;
  @Column({ type: 'boolean', default: false })
  activity_tracking_enabled: boolean;
  @Column({ type: 'boolean', default: false })
  privacy_notice_ack_required: boolean;
}
