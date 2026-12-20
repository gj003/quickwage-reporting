import { Global, Module } from '@nestjs/common';
import { DatabaseModule } from 'src/database/database.module';
import { ReportingNotificationsModule } from 'src/common/notifications/reporting-notifications.module';
import { ReportExportService } from './report-export.service';
import { ReportProviderRegistry } from './report-provider.registry';
import { ReportSavedViewService } from './report-saved-view.service';
import { ReportScheduleRunnerService } from './report-schedule-runner.service';
import { ReportScheduleService } from './report-schedule.service';

/**
 * Shared reporting platform: downloads, saved views, schedules and the
 * scheduler for every report module. Modules register a ReportProvider and
 * add a controller from createReportPlatformController().
 */
@Global()
@Module({
  imports: [DatabaseModule, ReportingNotificationsModule],
  providers: [
    ReportProviderRegistry,
    ReportExportService,
    ReportSavedViewService,
    ReportScheduleService,
    ReportScheduleRunnerService,
  ],
  exports: [
    ReportProviderRegistry,
    ReportExportService,
    ReportSavedViewService,
    ReportScheduleService,
  ],
})
export class ReportPlatformModule {}
