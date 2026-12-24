import { ReportingNotificationsService } from '../common/notifications/reporting-notifications.service.js';
import { BadRequestException, Injectable, Optional } from '@nestjs/common';
import { nanoid } from 'nanoid';
import type { Writable } from 'node:stream';
import { XlsxService } from '../common/xlsx/xlsx.service';
import { PdfService } from '../common/pdf/pdf.service';
import { REPORT_MIME, type ReportOptions, type ReportResult } from './report.types.js';

type Row = Record<string, unknown>;

/** Field separator of the EPFO ECR text file (the only text upload format so far). */
export const TEXT_FIELD_SEPARATOR = '#~#';

/** One line of a text upload file: the row's values in column order, no header. */
export const textLine = (row: Row) =>
  Object.values(row)
    .map((value) =>
      value === null || value === undefined
        ? ''
        : typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean'
          ? String(value).replace(/[\r\n]+/g, ' ')
          : JSON.stringify(value),
    )
    .join(TEXT_FIELD_SEPARATOR);

@Injectable()
export class ReportService {
  constructor(
    private readonly xlsx: XlsxService,
    private readonly pdf: PdfService,
    @Optional() private readonly notifications?: ReportingNotificationsService,
  ) {}

  async generate(data: Row | Row[], options: ReportOptions): Promise<ReportResult> {
    const rows = Array.isArray(data) ? data : [data];
    const title = options.title ?? 'Report';
    const filename = options.filename ?? `report-${nanoid(8)}.${options.format}`;

    let buffer: Buffer;
    switch (options.format) {
      case 'xlsx':
        buffer = await this.xlsx.buildReport(rows, options.sheetName ?? title);
        break;
      case 'pdf':
        buffer = await this.pdf.buildTable(title, rows);
        break;
      case 'txt':
        buffer = Buffer.from(rows.map((row) => `${textLine(row)}\n`).join(''), 'utf8');
        break;
      default:
        throw new BadRequestException(`Unsupported format: ${String(options.format)}`);
    }

    await this.notify(options);
    return { buffer, mimeType: REPORT_MIME[options.format], filename };
  }

  /**
   * Stream a report directly to a Writable. Use for large datasets so memory
   * stays flat. Pair with Content-Type / Content-Disposition from `headersFor`.
   */
  async stream(
    rows: AsyncIterable<Row> | Iterable<Row>,
    out: Writable,
    options: ReportOptions,
  ): Promise<void> {
    const title = options.title ?? 'Report';
    switch (options.format) {
      case 'xlsx':
        await this.xlsx.streamReport(rows, out, options.sheetName ?? title);
        break;
      case 'pdf':
        await this.pdf.streamTable(title, rows, out);
        break;
      case 'txt':
        for await (const row of rows) {
          if (options.signal?.aborted) break;
          if (!out.write(`${textLine(row)}\n`))
            await new Promise<void>((resolve) => out.once('drain', () => resolve()));
        }
        await new Promise<void>((resolve, reject) =>
          out.end((error?: Error | null) => (error ? reject(error) : resolve())),
        );
        break;
      default:
        throw new BadRequestException(`Unsupported format: ${String(options.format)}`);
    }
    await this.notify(options);
  }

  private async notify(options: ReportOptions) {
    if (options.notification && !options.signal?.aborted) {
      try {
        await this.notifications?.reportReady(options.notification);
      } catch {
        /* Report generation remains successful. */
      }
    }
  }

  headersFor(options: ReportOptions): { 'Content-Type': string; 'Content-Disposition': string } {
    const filename = options.filename ?? `report-${nanoid(8)}.${options.format}`;
    return {
      'Content-Type': REPORT_MIME[options.format],
      'Content-Disposition': `attachment; filename="${filename}"`,
    };
  }
}
