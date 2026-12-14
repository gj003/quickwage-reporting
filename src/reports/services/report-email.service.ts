import { BadRequestException, Injectable } from '@nestjs/common';
import { MailService } from 'src/common/mail/mail.service';
import { ReportService } from '../report.service';
import type { ReportFormat } from '../report.types';

export interface EmailReportOptions {
  format: ReportFormat;
  title: string;
  /** Base filename without extension. The format is appended automatically. */
  filename: string;
  subject: string;
  /** Plain-text email body. If omitted a default line is used. */
  body?: string;
  sheetName?: string;
}

export interface EmailReportResult {
  sent_to: string;
  messageId: string;
  rows: number;
}

@Injectable()
export class ReportEmailService {
  constructor(
    private readonly _reports: ReportService,
    private readonly _mail: MailService,
  ) {}

  /**
   * Build a report from the given rows and send it as an attachment to `to`.
   */
  async send(
    to: string | undefined,
    rows: Record<string, unknown>[],
    options: EmailReportOptions,
  ): Promise<EmailReportResult> {
    if (!to) {
      throw new BadRequestException('No recipient email address was provided.');
    }

    const report = await this._reports.generate(rows, {
      format: options.format,
      title: options.title,
      filename: `${options.filename}.${options.format}`,
      sheetName: options.sheetName ?? options.title,
    });

    const text =
      options.body ??
      `Attached is the ${options.title} report (${rows.length} record${
        rows.length === 1 ? '' : 's'
      }).`;

    const { messageId } = await this._mail.sendMail({
      to,
      subject: options.subject,
      text,
      attachments: [
        {
          filename: report.filename,
          content: report.buffer,
          contentType: report.mimeType,
        },
      ],
    });

    return { sent_to: to, messageId, rows: rows.length };
  }
}
