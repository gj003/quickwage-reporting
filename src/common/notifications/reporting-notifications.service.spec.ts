import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ReportingNotificationsService } from './reporting-notifications.service.js';
const recipient = {
  user_id: '11111111-1111-4111-8111-111111111111',
  company_id: '22222222-2222-4222-8222-222222222222',
};
describe('shared HRMS notifications', () => {
  const service = new ReportingNotificationsService();
  beforeEach(() => {
    vi.stubEnv('REPORTING_PUSH_ENABLED', 'true');
    vi.stubEnv('HRMS_NOTIFICATIONS_BASE_URL', 'https://hrms.example.com');
    vi.stubEnv('HRMS_NOTIFICATION_SERVICE_TOKEN', 'a'.repeat(40));
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });
  it('does nothing when disabled or anonymous', async () => {
    const fetcher = vi.fn();
    vi.stubGlobal('fetch', fetcher);
    expect(await service.resolveRecipient()).toBeNull();
    vi.stubEnv('REPORTING_PUSH_ENABLED', 'false');
    expect(await service.reportReady(recipient)).toEqual({ status: 'disabled' });
    expect(fetcher).not.toHaveBeenCalled();
  });
  it('resolves company and user through the authenticated profile', async () => {
    const fetcher = vi
      .fn()
      .mockResolvedValue({
        ok: true,
        json: async () => ({
          response: {
            response: { user_id: recipient.user_id, company: { company_id: recipient.company_id } },
          },
        }),
      });
    vi.stubGlobal('fetch', fetcher);
    expect(await service.resolveRecipient('Bearer user-token')).toEqual(recipient);
    expect(fetcher.mock.calls[0][1].headers).toEqual({ authorization: 'Bearer user-token' });
  });
  it('rejects failed profile authentication', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: false }));
    expect(await service.resolveRecipient('Bearer invalid')).toBeNull();
  });
  it('sends through HRMS and distinguishes inbox acceptance from push success', async () => {
    const fetcher = vi
      .fn()
      .mockResolvedValue({
        ok: true,
        json: async () => ({
          response: { notification_id: recipient.user_id, status: 'no_devices' },
        }),
      });
    vi.stubGlobal('fetch', fetcher);
    expect(await service.reportReady(recipient)).toMatchObject({
      status: 'accepted',
      push_status: 'no_devices',
    });
    expect(JSON.parse(fetcher.mock.calls[0][1].body)).toMatchObject(recipient);
    expect(fetcher.mock.calls[0][1].headers.authorization).toBeUndefined();
  });
  it('does not retry an ambiguous failure', async () => {
    const fetcher = vi.fn().mockRejectedValue(new Error('timeout'));
    vi.stubGlobal('fetch', fetcher);
    expect(await service.reportReady(recipient)).toEqual({ status: 'failed' });
    expect(fetcher).toHaveBeenCalledTimes(1);
  });
  it('rejects unsafe configured origins', async () => {
    vi.stubEnv('HRMS_NOTIFICATIONS_BASE_URL', 'http://external.example.com');
    const fetcher = vi.fn();
    vi.stubGlobal('fetch', fetcher);
    expect(await service.reportReady(recipient)).toEqual({ status: 'disabled' });
    expect(fetcher).not.toHaveBeenCalled();
  });
});
