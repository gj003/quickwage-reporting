import { createHmac, timingSafeEqual } from 'node:crypto';

export interface HrmsTokenPayload {
  user_id: string;
  user_type?: string;
  token_type?: string;
  aud?: string;
  iat?: number;
  exp?: number;
}

export class InvalidTokenError extends Error {}

const base64UrlDecode = (part: string): Buffer => Buffer.from(part, 'base64url');

/**
 * Verify an HS256 JWT signed by the HRMS backend (same JWT_SECRET) and return
 * its payload. Rejects other algorithms, bad signatures and expired tokens.
 */
export function verifyHs256(
  token: string,
  secret: string,
  nowSeconds = Date.now() / 1000,
): HrmsTokenPayload {
  const parts = token.split('.');
  if (parts.length !== 3) throw new InvalidTokenError('Malformed token.');
  const [headerPart, payloadPart, signaturePart] = parts;

  let header: { alg?: string };
  let payload: HrmsTokenPayload;
  try {
    header = JSON.parse(base64UrlDecode(headerPart).toString('utf8'));
    payload = JSON.parse(base64UrlDecode(payloadPart).toString('utf8'));
  } catch {
    throw new InvalidTokenError('Malformed token.');
  }
  if (header.alg !== 'HS256') throw new InvalidTokenError('Unsupported algorithm.');

  const expected = createHmac('sha256', secret).update(`${headerPart}.${payloadPart}`).digest();
  const actual = base64UrlDecode(signaturePart);
  if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) {
    throw new InvalidTokenError('Invalid signature.');
  }
  if (typeof payload.exp === 'number' && payload.exp < nowSeconds) {
    throw new InvalidTokenError('Token expired.');
  }
  return payload;
}
