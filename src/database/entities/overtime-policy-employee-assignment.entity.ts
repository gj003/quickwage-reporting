import { Column, Entity, Index, PrimaryGeneratedColumn } from 'typeorm';
import { SharedEntity } from 'src/database/entities/shared.entity';

@Entity('overtime_policy_employee_assignments')
@Index('idx_ot_policy_assignment_company_policy', [
  'company_id',
  'overtime_policy_id',
])
@Index(
  'uq_ot_policy_assignment_company_employee',
  ['company_id', 'employee_id'],
  {
    unique: true,
    where: '"deleted_at" IS NULL',
  },
)
export class OvertimePolicyEmployeeAssignmentEntity extends SharedEntity {
  @PrimaryGeneratedColumn('uuid')
  overtime_policy_employee_assignment_id: string;

  @Column({ type: 'uuid' })
  company_id: string;

  @Column({ type: 'uuid' })
  overtime_policy_id: string;

  @Column({ type: 'uuid' })
  employee_id: string;

  @Column({ type: 'varchar', length: 30, default: 'manual' })
  assigned_via: string;

  @Column({ type: 'date', nullable: true })
  effective_from?: string | null;

  @Column({ type: 'date', nullable: true })
  effective_upto?: string | null;

  @Column({ type: 'varchar', length: 20, default: 'assigned' })
  status: string;

  @Column({ type: 'timestamptz', default: () => 'CURRENT_TIMESTAMP' })
  readonly assigned_at: Date;
}
