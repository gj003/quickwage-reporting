import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { DataSource } from 'typeorm';
import { applyAdditions } from '../../../scripts/apply-initial-schema.cjs';
import { JwtService } from '@nestjs/jwt';
import { ReportingPushDeviceEntity } from '../../database/entities/reporting-push-device.entity.js';
import { UserNotificationEntity } from '../../database/entities/user-notification.entity.js';
import { UserEntity } from '../../database/entities/user.entity.js';
import { ReportingNotificationsService } from './reporting-notifications.service.js';
const recipient = {
  user_id: '11111111-1111-4111-8111-111111111111',
  company_id: '22222222-2222-4222-8222-222222222222',
};
const other = {
  user_id: '33333333-3333-4333-8333-333333333333',
  company_id: '44444444-4444-4444-8444-444444444444',
};
describe.skipIf(process.env.REPORTING_POSTGRES_TESTS !== '1')('reporting isolated storage', () => {
  let db: DataSource, setup: DataSource, service: ReportingNotificationsService;
  const schema = `reporting_push_test_${process.pid}`;
  beforeAll(async () => {
    const url = process.env.REPORTING_TEST_DATABASE_URL;
    if (!url || !new URL(url).pathname.includes('test'))
      throw new Error('Explicit test database URL required');
    setup = await new DataSource({ type: 'postgres', url }).initialize();
    await setup.query(`CREATE SCHEMA "${schema}"`);
    db = await new DataSource({
      type: 'postgres',
      url,
      schema,
      entities: [ReportingPushDeviceEntity, UserNotificationEntity],
      synchronize: false,
    }).initialize();
    await applyAdditions(db);
    expect(await applyAdditions(db)).toEqual({ tables: 0, columns: 0 });
    const adapter = {
      transaction: db.transaction.bind(db),
      getRepository: (entity: any) =>
        entity === UserEntity
          ? { findOne: async () => ({ ...recipient, active_status: 'ACTIVE' }) }
          : db.getRepository(entity),
    };
    service = new ReportingNotificationsService(adapter as any, new JwtService(), {
      enabled: () => false,
    } as any);
  });
  afterAll(async () => {
    if (db?.isInitialized) await db.destroy();
    if (setup?.isInitialized) {
      await setup.query(`DROP SCHEMA "${schema}" CASCADE`);
      await setup.destroy();
    }
  });
  it('registers idempotently, transfers tokens and excludes them from listing', async () => {
    const dto = {
      device_id: '55555555-5555-4555-8555-555555555555',
      token: 'test-token-01234567890123456789',
      platform: 'web',
    };
    await service.register(recipient, dto);
    await service.register(recipient, dto);
    expect((await service.devices(recipient, 1, 20)).total).toBe(1);
    expect((await service.devices(recipient, 1, 20)).list[0].token).toBeUndefined();
    await service.register(other, { ...dto, device_id: '66666666-6666-4666-8666-666666666666' });
    expect((await service.devices(recipient, 1, 20)).total).toBe(0);
    expect((await service.devices(other, 1, 20)).total).toBe(1);
  });
  it('keeps revocation tenant scoped', async () => {
    await service.revoke(recipient, '66666666-6666-4666-8666-666666666666');
    expect((await service.devices(other, 1, 20)).total).toBe(1);
    await service.revoke(other, '66666666-6666-4666-8666-666666666666');
    expect((await service.devices(other, 1, 20)).total).toBe(0);
  });
  it('persists inbox locally with database timestamps', async () => {
    const result = await service.reportReady(recipient);
    expect(result.status).toBe('disabled');
    const inbox = await service.inbox(recipient, 1, 20);
    expect(inbox.total).toBe(1);
    expect(inbox.list[0].created_at).toBeInstanceOf(Date);
    expect((await service.inbox(other, 1, 20)).total).toBe(0);
    await service.markRead(other, result.notification_id);
    expect((await service.inbox(recipient, 1, 20)).list[0].read_at).toBeNull();
    await service.markRead(recipient, result.notification_id);
    expect((await service.inbox(recipient, 1, 20)).list[0].read_at).toBeInstanceOf(Date);
  });
  it('serializes concurrent registration and enforces the device cap', async () => {
    const dto = {
      device_id: '77777777-7777-4777-8777-777777777777',
      token: 'concurrent-token-01234567890123456789',
      platform: 'web',
    };
    await Promise.all([service.register(other, dto), service.register(other, dto)]);
    expect((await service.devices(other, 1, 100)).total).toBe(1);
    for (let i = 1; i < 20; i++)
      await service.register(other, {
        ...dto,
        device_id: `77777777-7777-4777-8777-${String(i).padStart(12, '0')}`,
        token: `cap-token-01234567890123456789-${i}`,
      });
    await expect(
      service.register(other, {
        ...dto,
        device_id: '88888888-8888-4888-8888-888888888888',
        token: 'over-cap-token-01234567890123456789',
      }),
    ).rejects.toThrow('Maximum');
    expect((await service.devices(other, 1, 100)).total).toBe(20);
  });
  it('adds missing nullable columns without removing legacy fields or rows', async () => {
    await db.query(`ALTER TABLE "${schema}"."reporting_push_devices" DROP COLUMN label`);
    await db.query(
      `ALTER TABLE "${schema}"."reporting_push_devices" ADD legacy_data text DEFAULT 'preserve'`,
    );
    const result = await applyAdditions(db);
    expect(result).toEqual({ tables: 0, columns: 1 });
    const rows = await db.query(
      `SELECT label,legacy_data FROM "${schema}"."reporting_push_devices" WHERE deleted_at IS NULL`,
    );
    expect(rows).toHaveLength(20);
    expect(rows[0].legacy_data).toBe('preserve');
    expect(await applyAdditions(db)).toEqual({ tables: 0, columns: 0 });
  });
  it('fails safely when a populated table needs a required column without a default', async () => {
    await db.query(`ALTER TABLE "${schema}"."reporting_push_devices" DROP COLUMN label`);
    const metadata = db.getMetadata(ReportingPushDeviceEntity);
    const column = metadata.columns.find((column) => column.databaseName === 'label')!;
    column.isNullable = false;
    try {
      await expect(applyAdditions(db)).rejects.toThrow('default or backfill');
    } finally {
      column.isNullable = true;
    }
    expect(await db.getRepository(ReportingPushDeviceEntity).count({ where: other })).toBe(20);
    await applyAdditions(db);
  });
});
