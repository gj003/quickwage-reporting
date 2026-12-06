import { Column, Entity, Index, PrimaryGeneratedColumn } from 'typeorm';
import { SharedEntity } from 'src/database/entities/shared.entity';
import {
  OvertimeApprovalFlowType,
  OvertimeRequestForType,
  OvertimeRequestStatus,
} from 'src/common/enum';

@Entity('overtime_requests')
@Index('idx_ot_request_company', ['company_id'])
@Index('idx_ot_request_employee', ['company_id', 'employee_id'])
@Index('idx_ot_request_policy', ['company_id', 'overtime_policy_id'])
export class OvertimeRequestEntity extends SharedEntity {
  @PrimaryGeneratedColumn('uuid')
  overtime_request_id: string;

  @Column({ type: 'uuid' })
  company_id: string;

  @Column({ type: 'uuid' })
  employee_id: string;

  @Column({ type: 'uuid' })
  overtime_policy_id: string;

  @Column({ type: 'date' })
  from_date: string;

  @Column({ type: 'date' })
  to_date: string;

  @Column({ type: 'numeric', precision: 6, scale: 2 })
  ot_hours: number;

  @Column({
    type: 'enum',
    enum: OvertimeRequestForType,
    default: OvertimeRequestForType.OVERTIME_PAY,
  })
  request_for: OvertimeRequestForType;

  @Column({ type: 'text', nullable: true })
  note?: string | null;

  @Column({ type: 'jsonb', nullable: true, default: '[]' })
  notify_employee_ids?: string[] | null;

  @Column({
    type: 'enum',
    enum: OvertimeRequestStatus,
    default: OvertimeRequestStatus.PENDING,
  })
  status: OvertimeRequestStatus;

  @Column({
    type: 'enum',
    enum: OvertimeApprovalFlowType,
    nullable: true,
  })
  approval_flow_type?: OvertimeApprovalFlowType | null;

  @Column({ type: 'uuid', nullable: true })
  approved_by?: string | null;

  @Column({ type: 'timestamptz', nullable: true })
  approved_at?: Date | null;

  @Column({ type: 'text', nullable: true })
  approver_remark?: string | null;

  @Column({ type: 'uuid', nullable: true })
  created_by?: string | null;
}
