import { describe, expect, it, vi } from 'vitest';
import { ReportService } from './report.service.js';
const notification = {
  user_id: '11111111-1111-4111-8111-111111111111',
  company_id: '22222222-2222-4222-8222-222222222222',
};
describe('report completion notifications', () => {
  function setup() {
    const buildReport = vi.fn().mockResolvedValue(Buffer.from('report'));
    const streamReport = vi.fn().mockResolvedValue(undefined);
    const reportReady = vi.fn().mockResolvedValue({ status: 'accepted' });
    return {
      buildReport,
      reportReady,
      service: new ReportService(
        { buildReport, streamReport } as any,
        {} as any,
        { reportReady } as any,
      ),
    };
  }
  it('notifies after generating a report', async () => {
    const { service, reportReady } = setup();
    await service.generate([], { format: 'xlsx', notification });
    expect(reportReady).toHaveBeenCalledWith(notification);
  });
  it('does not notify for failed or unsupported reports', async () => {
    const { service, buildReport, reportReady } = setup();
    buildReport.mockRejectedValue(new Error('generation failed'));
    await expect(service.generate([], { format: 'xlsx', notification })).rejects.toThrow();
    await expect(service.generate([], { format: 'csv' as any, notification })).rejects.toThrow();
    expect(reportReady).not.toHaveBeenCalled();
  });
  it('does not break a report if notification delivery throws', async () => {
    const { service, reportReady } = setup();
    reportReady.mockRejectedValue(new Error('unavailable'));
    expect((await service.generate([], { format: 'xlsx', notification })).buffer.toString()).toBe(
      'report',
    );
  });
  it('does not notify anonymous or cancelled reports', async () => {
    const { service, reportReady } = setup();
    await service.generate([], { format: 'xlsx' });
    await service.stream([], {} as any, {
      format: 'xlsx',
      notification,
      signal: AbortSignal.abort(),
    });
    expect(reportReady).not.toHaveBeenCalled();
  });
});
