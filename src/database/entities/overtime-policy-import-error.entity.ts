import { Column, Entity, Index, PrimaryGeneratedColumn } from 'typeorm';
import { SharedEntity } from 'src/database/entities/shared.entity';

@Entity('overtime_policy_import_errors')
@Index('idx_ot_policy_import_error_batch', ['overtime_policy_import_batch_id'])
export class OvertimePolicyImportErrorEntity extends SharedEntity {
  @PrimaryGeneratedColumn('uuid')
  overtime_policy_import_error_id: string;

  @Column({ type: 'uuid' })
  overtime_policy_import_batch_id: string;

  @Column({ type: 'int' })
  row_number: number;

  @Column({ type: 'varchar', length: 500 })
  error: string;

  @Column({ type: 'jsonb', nullable: true })
  payload?: Record<string, any> | null;
}
