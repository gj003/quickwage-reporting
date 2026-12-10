import 'reflect-metadata';
import { DataSource, type DataSourceOptions } from 'typeorm';
import { join } from 'node:path';
import { databaseConfig } from './database.config.js';
import { ReportingPushDeviceEntity } from '../database/entities/reporting-push-device.entity.js';
import { UserNotificationEntity } from '../database/entities/user-notification.entity.js';
// Schema generation is explicit; importing this datasource never applies migrations.
const { autoLoadEntities: _autoLoadEntities, ...options } = databaseConfig();
export default new DataSource({
  ...options,
  type: 'postgres',
  synchronize: false,
  entities: [ReportingPushDeviceEntity, UserNotificationEntity],
  migrations: [join(__dirname, '../migrations/*.{js,ts}')],
  migrationsTableName: 'reporting_notification_migrations',
} as DataSourceOptions);
