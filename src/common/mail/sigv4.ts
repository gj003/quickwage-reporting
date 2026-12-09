import { createHash, createHmac } from 'node:crypto';

const sha256 = (data: string | Buffer) =>
  createHash('sha256').update(data).digest('hex');

const hmac = (key: Buffer | string, data: string) =>
  createHmac('sha256', key).update(data).digest();

export interface SigV4Input {
  method: string;
  url: string;
  region: string;
  service: string;
  body: string;
  accessKeyId: string;
  secretAccessKey: string;
  sessionToken?: string;
  extraHeaders?: Record<string, string>;
}

export function signRequest(i: SigV4Input): {
  url: string;
  headers: Record<string, string>;
} {
  const u = new URL(i.url);
  const now = new Date();
  const amzDate = now
    .toISOString()
    .replace(/[:-]|\.\d{3}/g, '');
  const dateStamp = amzDate.slice(0, 8);

  const payloadHash = sha256(i.body);

  const headers: Record<string, string> = {
    host: u.host,
    'x-amz-date': amzDate,
    'x-amz-content-sha256': payloadHash,
    ...(i.sessionToken ? { 'x-amz-security-token': i.sessionToken } : {}),
    ...(i.extraHeaders ?? {}),
  };

  const sortedKeys = Object.keys(headers)
    .map((k) => k.toLowerCase())
    .sort();
  const canonicalHeaders =
    sortedKeys
      .map((k) => `${k}:${headers[k].toString().trim().replace(/\s+/g, ' ')}`)
      .join('\n') + '\n';
  const signedHeaders = sortedKeys.join(';');

  const canonicalRequest = [
    i.method.toUpperCase(),
    u.pathname || '/',
    u.searchParams.toString(),
    canonicalHeaders,
    signedHeaders,
    payloadHash,
  ].join('\n');

  const credentialScope = `${dateStamp}/${i.region}/${i.service}/aws4_request`;
  const stringToSign = [
    'AWS4-HMAC-SHA256',
    amzDate,
    credentialScope,
    sha256(canonicalRequest),
  ].join('\n');

  const kDate = hmac(`AWS4${i.secretAccessKey}`, dateStamp);
  const kRegion = hmac(kDate, i.region);
  const kService = hmac(kRegion, i.service);
  const kSigning = hmac(kService, 'aws4_request');
  const signature = createHmac('sha256', kSigning)
    .update(stringToSign)
    .digest('hex');

  const authorization = `AWS4-HMAC-SHA256 Credential=${i.accessKeyId}/${credentialScope}, SignedHeaders=${signedHeaders}, Signature=${signature}`;

  return {
    url: i.url,
    headers: { ...headers, Authorization: authorization },
  };
}
