import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { JwtService } from '@nestjs/jwt';
import { ReportingNotificationsService } from './reporting-notifications.service.js';
import { UserEntity } from '../../database/entities/user.entity.js';
import { UserNotificationEntity } from '../../database/entities/user-notification.entity.js';
const recipient = {
  user_id: '11111111-1111-4111-8111-111111111111',
  company_id: '22222222-2222-4222-8222-222222222222',
};
const secret = 'reporting-local-secret-01234567890123456789';
describe('standalone reporting notifications', () => {
  const jwt = new JwtService();
  let user: any, inbox: any, devices: any, firebase: any, service: ReportingNotificationsService;
  beforeEach(() => {
    vi.stubEnv('NOTIFICATIONS_JWT_SECRET', secret);
    user = {
      findOne: vi.fn().mockResolvedValue({ ...recipient, isActive: true, active_status: 'ACTIVE' }),
    };
    inbox = {
      create: vi.fn((input) => input),
      save: vi.fn().mockResolvedValue({ user_notifications_id: recipient.user_id }),
      findAndCount: vi.fn().mockResolvedValue([[], 0]),
      update: vi.fn(),
    };
    devices = {
      find: vi
        .fn()
        .mockResolvedValue([{ device_id: recipient.user_id, token: 'fcm-device-token' }]),
      softDelete: vi.fn(),
      findAndCount: vi.fn().mockResolvedValue([[], 0]),
    };
    const db = {
      getRepository: vi.fn((entity) =>
        entity === UserEntity ? user : entity === UserNotificationEntity ? inbox : devices,
      ),
    };
    firebase = {
      enabled: vi.fn().mockReturnValue(true),
      send: vi
        .fn()
        .mockResolvedValue({ successCount: 1, failureCount: 0, responses: [{ success: true }] }),
    };
    service = new ReportingNotificationsService(db as any, jwt, firebase);
    vi.stubGlobal(
      'fetch',
      vi.fn(() => {
        throw new Error('HTTP must not be used');
      }),
    );
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });
  it('resolves signed user identity from its own database without HRMS', async () => {
    const token = jwt.sign({ user_id: recipient.user_id }, { secret, expiresIn: 60 });
    expect(await service.resolveRecipient(`Bearer ${token}`)).toEqual(recipient);
    expect(fetch).not.toHaveBeenCalled();
  });
  it('rejects wrong signatures, expired tokens and inactive users', async () => {
    expect(
      await service.resolveRecipient(
        `Bearer ${jwt.sign({ user_id: recipient.user_id }, { secret: 'wrong', expiresIn: 60 })}`,
      ),
    ).toBeNull();
    expect(
      await service.resolveRecipient(
        `Bearer ${jwt.sign({ user_id: recipient.user_id }, { secret, expiresIn: -1 })}`,
      ),
    ).toBeNull();
    user.findOne.mockResolvedValue({ ...recipient, active_status: 'SUSPENDED' });
    expect(
      await service.resolveRecipient(
        `Bearer ${jwt.sign({ user_id: recipient.user_id }, { secret, expiresIn: 60 })}`,
      ),
    ).toBeNull();
  });
  it('stores inbox and sends directly to Firebase', async () => {
    expect(await service.reportReady(recipient)).toMatchObject({ status: 'sent', sent: 1 });
    expect(inbox.save).toHaveBeenCalled();
    expect(firebase.send).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ ...recipient, module: 'REPORTING' }),
      }),
    );
    expect(fetch).not.toHaveBeenCalled();
  });
  it('retains inbox when disabled or no devices exist', async () => {
    firebase.enabled.mockReturnValue(false);
    expect(await service.reportReady(recipient)).toMatchObject({ status: 'disabled' });
    firebase.enabled.mockReturnValue(true);
    devices.find.mockResolvedValue([]);
    expect(await service.reportReady(recipient)).toMatchObject({ status: 'no_devices' });
    expect(firebase.send).not.toHaveBeenCalled();
  });
  it('retains inbox on provider failure without retries', async () => {
    firebase.send.mockRejectedValue(new Error('provider unavailable'));
    expect(await service.reportReady(recipient)).toMatchObject({ status: 'failed' });
    expect(firebase.send).toHaveBeenCalledTimes(1);
    expect(inbox.save).toHaveBeenCalledTimes(1);
  });
  it('prunes invalid tokens within recipient scope', async () => {
    firebase.send.mockResolvedValue({
      successCount: 0,
      failureCount: 1,
      responses: [{ error: { code: 'messaging/registration-token-not-registered' } }],
    });
    await service.reportReady(recipient);
    expect(devices.softDelete).toHaveBeenCalledWith({
      ...recipient,
      device_id: recipient.user_id,
      token: 'fcm-device-token',
    });
  });
  it('rejects cross-tenant recipients and external links', async () => {
    user.findOne.mockResolvedValue(null);
    await expect(service.reportReady(recipient)).rejects.toThrow('not active');
    await expect(
      service.sendPushNotification(recipient, {
        title: 'Report',
        action_link: '//external.example',
      }),
    ).rejects.toThrow('Invalid');
    expect(inbox.save).not.toHaveBeenCalled();
  });
  it('scopes device listing and inbox reads', async () => {
    await service.devices(recipient, 2, 10);
    await service.inbox(recipient, 1, 20);
    expect(devices.findAndCount).toHaveBeenCalledWith(
      expect.objectContaining({
        where: recipient,
        skip: 10,
        take: 10,
        select: { device_id: true, platform: true, label: true },
      }),
    );
    expect(inbox.findAndCount).toHaveBeenCalledWith(
      expect.objectContaining({ where: { ...recipient, module: 'REPORTING' } }),
    );
  });
});
