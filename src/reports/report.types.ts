import type { NotificationRecipient } from '../common/notifications/reporting-notifications.service.js';
/** pdf, xlsx, or txt (delimited text upload files such as the EPFO ECR). */
export type ReportFormat = 'pdf' | 'xlsx' | 'txt';

export interface ReportOptions {
  format: ReportFormat;
  notification?: NotificationRecipient;
  signal?: AbortSignal;
  title?: string;
  filename?: string;
  sheetName?: string;
}

export interface ReportResult {
  buffer: Buffer;
  mimeType: string;
  filename: string;
}

export const REPORT_MIME: Record<ReportFormat, string> = {
  pdf: 'application/pdf',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  txt: 'text/plain; charset=utf-8',
};
