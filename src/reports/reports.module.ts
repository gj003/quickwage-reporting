import { ReportingNotificationsModule } from '../common/notifications/reporting-notifications.module.js';
import { Module } from '@nestjs/common';
import { ReportsController } from './reports.controller.js';
import { ReportService } from './report.service.js';

@Module({
  imports: [ReportingNotificationsModule],
  controllers: [ReportsController],
  providers: [ReportService],
  exports: [ReportService],
})
export class ReportsModule {}
