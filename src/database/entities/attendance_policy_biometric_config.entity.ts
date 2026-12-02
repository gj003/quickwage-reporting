import { Column, Entity, Index, PrimaryGeneratedColumn } from 'typeorm';
import { SharedEntity } from 'src/database/entities/shared.entity';

@Entity('attendance_policy_biometric_config')
@Index('idx_attendance_policy_biometric_org_policy', [
  'org_id',
  'attendance_policy_id',
])
export class AttendancePolicyBiometricConfigEntity extends SharedEntity {
  @PrimaryGeneratedColumn('uuid')
  attendance_policy_biometric_config_id: string;

  @Column({ type: 'uuid' })
  org_id: string;

  @Column({ type: 'uuid' })
  attendance_policy_id: string;

  @Column({ type: 'varchar', length: 100 })
  integration_method: string;

  @Column({ type: 'int', default: 15 })
  sync_interval_minutes: number;

  @Column({ type: 'jsonb', default: () => "'[]'::jsonb" })
  supported_device_types: string[];

  @Column({ type: 'boolean', default: false })
  fallback_mode_enabled: boolean;

  @Column({ type: 'boolean', default: false })
  offline_capability_enabled: boolean;

  @Column({ type: 'boolean', default: false })
  heartbeat_monitoring_enabled: boolean;

  @Column({ type: 'varchar', length: 50, default: 'ready_for_configuration' })
  device_connection_status: string;
}
