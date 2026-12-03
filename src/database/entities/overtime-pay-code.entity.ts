import { Column, Entity, Index, PrimaryGeneratedColumn } from 'typeorm';
import { SharedEntity } from 'src/database/entities/shared.entity';
import { OTPaymentBasisType } from 'src/common/enum';

@Entity('overtime_pay_codes')
@Index('idx_overtime_pay_code_company', ['company_id'])
@Index('uq_overtime_pay_code_company', ['company_id', 'pay_code'], {
  unique: true,
})
export class OvertimePayCodeEntity extends SharedEntity {
  @PrimaryGeneratedColumn('uuid')
  pay_code_id: string;

  @Column({ type: 'uuid' })
  company_id: string;

  @Column({ type: 'varchar', length: 255 })
  name: string;

  @Column({ type: 'text', nullable: true })
  description?: string | null;

  @Column({ type: 'varchar', length: 50 })
  pay_code: string;

  @Column({ type: 'enum', enum: OTPaymentBasisType })
  payment_basis_type: OTPaymentBasisType;

  // Multiplier for HOURLY_MULTIPLIER (e.g., 0.5 = 0.5x hourly pay)
  // Fixed amount for FIXED_PER_HOUR
  @Column({ type: 'numeric', precision: 10, scale: 4, nullable: true })
  payment_value?: number | null;

  // JavaScript formula expression for LUMP_SUM (e.g., "[CTC] - [BASIC] * 0.5")
  @Column({ type: 'text', nullable: true })
  formula?: string | null;

  @Column({ type: 'uuid' })
  created_by: string;
}
