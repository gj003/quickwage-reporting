import { Column, Entity, Index, PrimaryGeneratedColumn } from 'typeorm';
import { SharedEntity } from 'src/database/entities/shared.entity';

@Entity('attendance_policy_geo_fence')
@Index('idx_attendance_policy_geo_org_policy', [
  'org_id',
  'attendance_policy_id',
])
export class AttendancePolicyGeoFenceEntity extends SharedEntity {
  @PrimaryGeneratedColumn('uuid')
  attendance_policy_geo_fence_id: string;

  @Column({ type: 'uuid' })
  org_id: string;

  @Column({ type: 'uuid' })
  attendance_policy_id: string;

  @Column({ type: 'boolean', default: false })
  is_enabled: boolean;

  @Column({ type: 'jsonb', default: () => "'[]'::jsonb" })
  geo_fences: Record<string, unknown>[];

  @Column({ type: 'boolean', default: false })
  strict_mode: boolean;
}
