import { Column, Entity, Index, PrimaryGeneratedColumn } from 'typeorm';
import { SharedEntity } from 'src/database/entities/shared.entity';

@Entity('attendance_policy')
@Index('idx_attendance_policy_org', ['org_id'])
@Index('uq_attendance_policy_org_code', ['org_id', 'attendance_policy_code'], {
  unique: true,
})
export class AttendancePolicyEntity extends SharedEntity {
  @PrimaryGeneratedColumn('uuid')
  attendance_policy_id: string;

  @Column({ type: 'uuid' })
  org_id: string;

  @Column({ type: 'varchar', length: 32 })
  attendance_policy_code: string;

  @Column({ type: 'varchar', length: 255 })
  policy_name: string;

  @Column({ type: 'text', nullable: true })
  description?: string | null;

  @Column({ type: 'varchar', length: 20, default: 'inactive' })
  status: string;

  @Column({ type: 'varchar', length: 60, nullable: true })
  default_capture_method?: string | null;

  @Column({ type: 'boolean', default: false })
  is_geo_fencing_enabled: boolean;

  @Column({ type: 'boolean', default: false })
  is_ip_restrictions_enabled: boolean;

  @Column({ type: 'uuid' })
  created_by: string;
}
