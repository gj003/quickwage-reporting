import { describe, expect, it, vi } from 'vitest';
import { ReportsController } from './reports.controller.js';

describe('report notification identity', () => {
  it('uses verified requester identity and ignores supplied recipients', async () => {
    const recipient = { user_id: 'verified-user', company_id: 'verified-company' };
    const generate = vi
      .fn()
      .mockResolvedValue({
        buffer: Buffer.from('ok'),
        mimeType: 'application/pdf',
        filename: 'test.pdf',
      });
    const resolveRecipient = vi.fn().mockResolvedValue(recipient);
    const controller = new ReportsController({ generate } as any, { resolveRecipient } as any);
    const response = { set: vi.fn().mockReturnThis(), send: vi.fn() };
    await controller.generate(
      'pdf',
      { rows: [], notification: { user_id: 'victim' } } as any,
      response as any,
      { headers: { authorization: 'Bearer requester' } } as any,
    );
    expect(resolveRecipient).toHaveBeenCalledWith('Bearer requester');
    expect(generate).toHaveBeenCalledWith([], expect.objectContaining({ notification: recipient }));
  });
});
