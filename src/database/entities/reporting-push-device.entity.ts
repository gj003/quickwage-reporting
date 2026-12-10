import { Column, Entity, Index, PrimaryColumn } from 'typeorm';
import { SharedEntity } from './shared.entity.js';

@Entity('reporting_push_devices')
@Index(['company_id', 'user_id'])
@Index(['token'], { unique: true })
export class ReportingPushDeviceEntity extends SharedEntity {
  @PrimaryColumn('uuid') device_id: string;
  @Column('uuid') company_id: string;
  @Column('uuid') user_id: string;
  @Column({ type: 'varchar', length: 2048, select: false }) token: string;
  @Column({ type: 'varchar', length: 10 }) platform: string;
  @Column({ type: 'varchar', length: 100, nullable: true }) label?: string;
}
