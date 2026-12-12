import { Inject, Injectable, Logger } from '@nestjs/common';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { MailModuleOptions, SendMailOptions } from './mail.types';
import { buildMime } from './mime.builder';
import { signRequest } from './sigv4';

export const MAIL_MODULE_OPTIONS = 'MAIL_MODULE_OPTIONS';

interface SesSendResponse {
  MessageId: string;
}

@Injectable()
export class MailService {
  private readonly logger = new Logger(MailService.name);

  constructor(@Inject(MAIL_MODULE_OPTIONS) private readonly options: MailModuleOptions) {}

  async sendMail(opts: SendMailOptions): Promise<{ messageId: string }> {
    const accessKeyId = this.options.accessKeyId ?? process.env.AWS_ACCESS_KEY_ID;
    const secretAccessKey = this.options.secretAccessKey ?? process.env.AWS_SECRET_ACCESS_KEY;
    if (!accessKeyId || !secretAccessKey) {
      throw new Error('AWS SES credentials are not configured');
    }

    const { html, text } = await this.resolveBody(opts);
    const to = this.toArray(opts.to);
    const cc = opts.cc ? this.toArray(opts.cc) : undefined;
    const bcc = opts.bcc ? this.toArray(opts.bcc) : undefined;

    const mime = await buildMime({
      from: opts.from ?? this.options.defaultFrom,
      to,
      cc,
      bcc,
      replyTo: opts.replyTo,
      subject: opts.subject,
      html,
      text,
      attachments: opts.attachments,
    });

    const body = JSON.stringify({
      FromEmailAddress: opts.from ?? this.options.defaultFrom,
      Destination: {
        ToAddresses: to,
        CcAddresses: cc,
        BccAddresses: bcc,
      },
      ReplyToAddresses: opts.replyTo ? this.toArray(opts.replyTo) : undefined,
      Content: { Raw: { Data: mime.toString('base64') } },
    });

    const url = `https://email.${this.options.region}.amazonaws.com/v2/email/outbound-emails`;
    const { headers } = signRequest({
      method: 'POST',
      url,
      region: this.options.region,
      service: 'ses',
      body,
      accessKeyId,
      secretAccessKey,
      sessionToken: process.env.AWS_SESSION_TOKEN,
      extraHeaders: { 'content-type': 'application/json' },
    });

    const res = await fetch(url, { method: 'POST', headers, body });
    const payload = (await res.json().catch(() => ({}))) as
      SesSendResponse | { message?: string; Message?: string };

    if (!res.ok) {
      const msg =
        (payload as { message?: string; Message?: string }).message ??
        (payload as { message?: string; Message?: string }).Message ??
        res.statusText;
      throw new Error(`SES send failed (${res.status}): ${msg}`);
    }

    const messageId = (payload as SesSendResponse).MessageId;
    this.logger.log(`SES email sent: ${messageId}`);
    return { messageId };
  }

  private toArray(v: string | string[]): string[] {
    return Array.isArray(v) ? v : [v];
  }

  private async resolveBody(opts: SendMailOptions): Promise<{ html?: string; text?: string }> {
    if (!opts.template) return { html: opts.html, text: opts.text };
    const dir = this.options.templatesDir ?? join(process.cwd(), 'templates');
    const path = join(dir, `${opts.template.name}.html`);
    const raw = await readFile(path, 'utf8');
    return { html: this.render(raw, opts.template.context ?? {}), text: opts.text };
  }

  private render(tpl: string, ctx: Record<string, unknown>): string {
    return tpl.replace(/\{\{\s*([\w.]+)\s*\}\}/g, (_, key: string) => {
      const value = key
        .split('.')
        .reduce<unknown>(
          (acc, k) =>
            acc && typeof acc === 'object' ? (acc as Record<string, unknown>)[k] : undefined,
          ctx,
        );
      if (value == null) return '';
      if (typeof value === 'object') return JSON.stringify(value);
      if (typeof value === 'string') return value;
      if (typeof value === 'number' || typeof value === 'boolean' || typeof value === 'bigint')
        return value.toString();
      return '';
    });
  }
}
