import { Global, Module } from '@nestjs/common';
import { ReportService } from '../report.service';
import { ReportDownloadService } from './report-download.service';
import { ReportEmailService } from './report-email.service';

@Global()
@Module({
  providers: [ReportService, ReportDownloadService, ReportEmailService],
  exports: [ReportService, ReportDownloadService, ReportEmailService],
})
export class ReportsSharedModule {}
