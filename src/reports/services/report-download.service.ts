import { Injectable } from '@nestjs/common';
import type { Response } from 'express';
import { ReportService } from '../report.service';
import type { ReportFormat } from '../report.types';

export interface DownloadOptions {
  format: ReportFormat;
  title: string;
  /** Base filename without extension. The format is appended automatically. */
  filename: string;
  sheetName?: string;
}

@Injectable()
export class ReportDownloadService {
  constructor(private readonly _reports: ReportService) {}

  /**
   * Generate a report from the given rows and write it to `res` as an
   * attachment. The caller supplies rows already shaped for the report.
   */
  async send(
    res: Response,
    rows: Record<string, unknown>[],
    options: DownloadOptions,
  ): Promise<void> {
    const report = await this._reports.generate(rows, {
      format: options.format,
      title: options.title,
      filename: `${options.filename}.${options.format}`,
      sheetName: options.sheetName ?? options.title,
    });

    res
      .set({
        'Content-Type': report.mimeType,
        'Content-Disposition': `attachment; filename="${report.filename}"`,
        'Content-Length': report.buffer.length.toString(),
      })
      .send(report.buffer);
  }
}
