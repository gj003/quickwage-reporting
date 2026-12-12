import 'reflect-metadata';
import { DataSource, type DataSourceOptions } from 'typeorm';
import { databaseConfig } from './database.config.js';
import { allEntities } from '../database/entity-mapping.js';
// One metadata-driven initial schema; no timestamped migration files are generated.
const { autoLoadEntities: _autoLoadEntities, ...options } = databaseConfig();
export default new DataSource({
  ...options,
  type: 'postgres',
  synchronize: false,
  migrationsRun: false,
  entities: allEntities,
} as DataSourceOptions);
