import { readFile } from 'node:fs/promises';
import { basename } from 'node:path';
import type { MailAttachment } from './mail.types';

interface BuildMimeInput {
  from: string;
  to: string[];
  cc?: string[];
  bcc?: string[];
  replyTo?: string | string[];
  subject: string;
  html?: string;
  text?: string;
  attachments?: MailAttachment[];
}

const CRLF = '\r\n';

const boundary = (prefix: string) =>
  `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2)}`;

const encodeHeader = (value: string) =>
  /[^\x20-\x7e]/.test(value)
    ? `=?utf-8?B?${Buffer.from(value, 'utf8').toString('base64')}?=`
    : value;

const chunk = (s: string, size = 76) => s.match(new RegExp(`.{1,${size}}`, 'g'))?.join(CRLF) ?? s;

async function resolveAttachment(a: MailAttachment): Promise<{
  filename: string;
  contentType: string;
  base64: string;
  cid?: string;
}> {
  let buf: Buffer;
  if (a.content != null) {
    buf = Buffer.isBuffer(a.content)
      ? a.content
      : Buffer.from(a.content, (a.encoding as BufferEncoding) ?? 'utf8');
  } else if (a.path) {
    buf = await readFile(a.path);
  } else {
    throw new Error(`Attachment "${a.filename}" has no content or path`);
  }
  return {
    filename: a.filename ?? (a.path ? basename(a.path) : 'attachment'),
    contentType: a.contentType ?? 'application/octet-stream',
    base64: chunk(buf.toString('base64')),
    cid: a.cid,
  };
}

export async function buildMime(input: BuildMimeInput): Promise<Buffer> {
  const alt = boundary('alt');
  const mixed = boundary('mix');
  const hasAttachments = !!input.attachments?.length;

  const headers: string[] = [
    `From: ${input.from}`,
    `To: ${input.to.join(', ')}`,
  ];
  if (input.cc?.length) headers.push(`Cc: ${input.cc.join(', ')}`);
  if (input.replyTo) {
    const rt = Array.isArray(input.replyTo) ? input.replyTo.join(', ') : input.replyTo;
    headers.push(`Reply-To: ${rt}`);
  }
  headers.push(`Subject: ${encodeHeader(input.subject)}`);
  headers.push('MIME-Version: 1.0');

  const bodyParts: string[] = [];
  const text = input.text ?? '';
  const html = input.html ?? '';

  const altBlock = [
    `--${alt}`,
    'Content-Type: text/plain; charset=utf-8',
    'Content-Transfer-Encoding: base64',
    '',
    chunk(Buffer.from(text, 'utf8').toString('base64')),
    `--${alt}`,
    'Content-Type: text/html; charset=utf-8',
    'Content-Transfer-Encoding: base64',
    '',
    chunk(Buffer.from(html, 'utf8').toString('base64')),
    `--${alt}--`,
  ].join(CRLF);

  if (hasAttachments) {
    headers.push(`Content-Type: multipart/mixed; boundary="${mixed}"`);
    bodyParts.push('', `--${mixed}`);
    bodyParts.push(`Content-Type: multipart/alternative; boundary="${alt}"`, '');
    bodyParts.push(altBlock);

    for (const att of input.attachments ?? []) {
      const r = await resolveAttachment(att);
      bodyParts.push(`--${mixed}`);
      bodyParts.push(`Content-Type: ${r.contentType}; name="${r.filename}"`);
      bodyParts.push('Content-Transfer-Encoding: base64');
      const disp = r.cid ? 'inline' : 'attachment';
      bodyParts.push(`Content-Disposition: ${disp}; filename="${r.filename}"`);
      if (r.cid) bodyParts.push(`Content-ID: <${r.cid}>`);
      bodyParts.push('', r.base64);
    }
    bodyParts.push(`--${mixed}--`);
  } else {
    headers.push(`Content-Type: multipart/alternative; boundary="${alt}"`);
    bodyParts.push('', altBlock);
  }

  return Buffer.from(headers.join(CRLF) + CRLF + bodyParts.join(CRLF), 'utf8');
}
