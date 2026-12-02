import { Column, Entity, Index, PrimaryGeneratedColumn } from 'typeorm';
import { SharedEntity } from 'src/database/entities/shared.entity';

@Entity('attendance_policy_ip_restriction')
@Index('idx_attendance_policy_ip_org_policy', [
  'org_id',
  'attendance_policy_id',
])
@Index('uq_attendance_policy_ip_org_code', ['org_id', 'ip_restriction_code'], {
  unique: true,
})
export class AttendancePolicyIpRestrictionEntity extends SharedEntity {
  @PrimaryGeneratedColumn('uuid')
  attendance_policy_ip_restriction_id: string;

  @Column({ type: 'uuid' })
  org_id: string;

  @Column({ type: 'uuid' })
  attendance_policy_id: string;

  @Column({ type: 'varchar', length: 32 })
  ip_restriction_code: string;

  @Column({ type: 'varchar', length: 120 })
  name: string;

  @Column({ type: 'varchar', length: 64 })
  cidr_or_ip: string;

  @Column({ type: 'varchar', length: 20, default: 'active' })
  status: string;
}
