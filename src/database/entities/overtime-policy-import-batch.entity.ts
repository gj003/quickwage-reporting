import {
  BeforeInsert,
  Column,
  Entity,
  Index,
  PrimaryGeneratedColumn,
} from 'typeorm';
import { SharedEntity } from 'src/database/entities/shared.entity';
import { generatePrefixedCode } from 'src/common/utility';

@Entity('overtime_policy_import_batches')
@Index('idx_ot_policy_import_company_status', ['company_id', 'status'])
export class OvertimePolicyImportBatchEntity extends SharedEntity {
  @PrimaryGeneratedColumn('uuid')
  overtime_policy_import_batch_id: string;

  @Column({ type: 'uuid' })
  company_id: string;

  @Column({ type: 'varchar', length: 50, unique: true })
  import_code: string;

  @Column({
    type: 'varchar',
    length: 30,
    default: 'OVERTIME_POLICY_ASSIGNMENT',
  })
  import_type: string;

  @Column({ type: 'varchar', length: 20, default: 'PENDING' })
  status: string;

  @Column({ type: 'int', default: 0 })
  total_rows: number;

  @Column({ type: 'int', default: 0 })
  success_count: number;

  @Column({ type: 'int', default: 0 })
  failure_count: number;

  @Column({ type: 'varchar', length: 255, nullable: true })
  file_name?: string | null;

  @Column({ type: 'timestamptz', nullable: true })
  started_at?: Date | null;

  @Column({ type: 'timestamptz', nullable: true })
  completed_at?: Date | null;

  @Column({ type: 'uuid' })
  created_by: string;

  @BeforeInsert()
  assignCode(): void {
    if (!this.import_code) {
      this.import_code = generatePrefixedCode('OT_POLICY_IMPORT');
    }
  }
}
