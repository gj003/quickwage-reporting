import pino from 'pino';
import { describe, expect, it } from 'vitest';
import { requestRedaction } from './redact-request';

describe('requestRedaction', () => {
  it('hides the token and search text, and keeps the rest of the address', () => {
    const lines: string[] = [];
    const logger = pino({ redact: requestRedaction }, { write: (line) => void lines.push(line) });
    logger.info({
      req: {
        url: '/reports/x/run?page=1&search=ABCDE1234F&limit=5',
        query: { page: '1', search: 'ABCDE1234F' },
        headers: { authorization: 'Bearer token' },
      },
    });
    expect(lines[0]).not.toMatch(/ABCDE1234F|Bearer/);
    expect(JSON.parse(lines[0]).req).toMatchObject({
      url: '/reports/x/run?page=1&search=[Redacted]&limit=5',
      query: { page: '1' },
    });
  });
});
