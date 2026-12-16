const { Table, TableColumn } = require('typeorm');
const { TableUtils } = require('typeorm/schema-builder/util/TableUtils');
const path = require('node:path');

/**
 * Keeps `updated_at` database-managed for direct SQL updates, not only ORM
 * saves. Applied to NEW tables only; existing tables need reviewed handling.
 */
async function addUpdatedAtTrigger(runner, source, metadata) {
  const column = metadata.columns.find(c => c.databaseName === 'updated_at');
  if (!column || !/^timestamp/.test(String(column.type))) return;
  const tableName = metadata.tableName;
  const schema = metadata.schema || source.driver.options.schema;
  const schemaPrefix = schema ? `${source.driver.escape(schema)}.` : '';
  const fn = `${schemaPrefix}quickwage_set_updated_at`;
  const escapedTable = `${schemaPrefix}${source.driver.escape(tableName)}`;
  const trigger = source.driver.escape(`trg_${tableName}_updated_at`.slice(0, 63));
  await runner.query(
    `CREATE OR REPLACE FUNCTION ${fn}() RETURNS trigger AS $$ BEGIN NEW.updated_at = clock_timestamp(); RETURN NEW; END $$ LANGUAGE plpgsql`,
  );
  await runner.query(`DROP TRIGGER IF EXISTS ${trigger} ON ${escapedTable}`);
  await runner.query(`CREATE TRIGGER ${trigger} BEFORE UPDATE ON ${escapedTable} FOR EACH ROW EXECUTE FUNCTION ${fn}()`);
}

/** Additive deployment: never drops, renames or changes an existing column. */
async function applyAdditions(source) {
  const runner = source.createQueryRunner();
  await runner.connect();
  await runner.startTransaction();
  try {
    await runner.query("SELECT pg_advisory_xact_lock(hashtext('quickwage-additive-schema'))");
    const created = [];
    let columns = 0;
    for (const metadata of source.entityMetadatas) {
      if (!metadata.synchronize || metadata.tableType === 'view' || metadata.tableType === 'entity-child') continue;
      const desired = Table.create(metadata, source.driver);
      const existing = await runner.getTable(metadata.tablePath);
      if (!existing) {
        await runner.createTable(desired, true, false, false);
        created.push({ table: desired, metadata });
        continue;
      }
      for (const column of metadata.columns) {
        if (column.isVirtualProperty || existing.findColumnByName(column.databaseName)) continue;
        if (column.isPrimary) throw new Error(`New primary column ${metadata.tablePath}.${column.databaseName} requires explicit reviewed handling.`);
        // A required field without a default needs an explicit backfill on nonempty tables.
        if (!column.isNullable && column.default === undefined && !column.isGenerated) {
          const escaped = metadata.tablePath.split('.').map(part => source.driver.escape(part)).join('.');
          if ((await runner.query(`SELECT 1 FROM ${escaped} LIMIT 1`)).length) {
            throw new Error(`New required column ${metadata.tablePath}.${column.databaseName} needs a default or backfill before deployment.`);
          }
        }
        await runner.addColumn(existing, new TableColumn(TableUtils.createTableColumnOptions(column, source.driver)));
        columns++;
      }
    }
    // All referenced tables now exist. Constraints/indexes are only created for NEW tables.
    for (const { table, metadata } of created) {
      if (table.indices.length) await runner.createIndices(table, [...table.indices]);
      if (table.foreignKeys.length) await runner.createForeignKeys(table, [...table.foreignKeys]);
      await addUpdatedAtTrigger(runner, source, metadata);
    }
    await runner.commitTransaction();
    return { tables: created.length, columns };
  } catch (error) {
    await runner.rollbackTransaction();
    throw error;
  } finally { await runner.release(); }
}

async function deploy(dataSourceFile, runInitial = false) {
  require('tsconfig-paths').register({ baseUrl: path.resolve('dist'), paths: { 'src/*': ['*'] } });
  const loaded = require(path.resolve(dataSourceFile));
  const source = Object.values(loaded).find(value => value && typeof value.initialize === 'function' && value.options);
  if (!source) throw new Error('Initial schema datasource not found.');
  source.setOptions({ synchronize: false, migrationsRun: false });
  await source.initialize();
  const lock = source.createQueryRunner();
  await lock.connect();
  try {
    await lock.query("SELECT pg_advisory_lock(hashtext('quickwage-schema-deploy'))");
    if (runInitial) await source.runMigrations({ transaction: 'all' });
    console.log('Initial schema additions applied:', await applyAdditions(source));
  } finally {
    await lock.query("SELECT pg_advisory_unlock(hashtext('quickwage-schema-deploy'))");
    await lock.release();
    await source.destroy();
  }
}
if (require.main === module) deploy(process.argv[2],process.argv.includes('--initial')).catch(error => {
  console.error('Schema deployment failed:', error.message);
  process.exitCode = 1;
});
module.exports = { applyAdditions };
