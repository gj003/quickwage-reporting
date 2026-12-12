import { describe, expect, it, vi } from 'vitest';
import { ReportingNotificationsController } from './reporting-notifications.controller.js';
import { RegisterNotificationDeviceDto } from './notification.dto.js';
import { validate } from 'class-validator';

describe('reporting notification APIs', () => {
  it('requires authentication for device and inbox access', async () => {
    const service = { resolveRecipient: vi.fn().mockResolvedValue(null), devices: vi.fn() };
    const controller = new ReportingNotificationsController(service as any, {} as any);
    await expect(controller.devices({ page: 1, limit: 20 })).rejects.toMatchObject({ status: 401 });
    expect(service.devices).not.toHaveBeenCalled();
  });
  it('takes tenancy from verified identity rather than request data', async () => {
    const recipient = { user_id: 'user', company_id: 'company' };
    const service = { resolveRecipient: vi.fn().mockResolvedValue(recipient), register: vi.fn() };
    const controller = new ReportingNotificationsController(service as any, {} as any);
    const dto = { device_id: 'device', token: 'token', platform: 'web' };
    await controller.register(dto, 'Bearer token');
    expect(service.register).toHaveBeenCalledWith(recipient, dto);
  });
  it('validates device UUID, platform and token', async () => {
    const dto = Object.assign(new RegisterNotificationDeviceDto(), {
      device_id: 'invalid',
      platform: 'unknown',
      token: 'short',
    });
    expect((await validate(dto)).map((error) => error.property).sort()).toEqual([
      'device_id',
      'platform',
      'token',
    ]);
  });
});
