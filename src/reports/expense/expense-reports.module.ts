import { Module } from '@nestjs/common';
import { AuthModule } from 'src/auth/auth.module';
import { PermissionGuard } from 'src/auth/permission.guard';
import { DatabaseModule } from 'src/database/database.module';
import { ReportingNotificationsModule } from 'src/common/notifications/reporting-notifications.module';
import { ExpenseReportsController } from './expense-reports.controller';
import { ExpenseReportService } from './expense-report.service';
import { ReportExportService } from './report-export.service';
import { ReportSavedViewService } from './report-saved-view.service';
import { ReportSavedViewsController } from './report-saved-views.controller';
import { ReportScheduleService } from './report-schedule.service';
import { ReportScheduleRunnerService } from './report-schedule-runner.service';
import { ReportSchedulesController } from './report-schedules.controller';

@Module({
  imports: [AuthModule, DatabaseModule, ReportingNotificationsModule],
  // Views and schedules first: their static paths must win over /:type/... routes.
  controllers: [ReportSavedViewsController, ReportSchedulesController, ExpenseReportsController],
  providers: [
    PermissionGuard,
    ExpenseReportService,
    ReportExportService,
    ReportSavedViewService,
    ReportScheduleService,
    ReportScheduleRunnerService,
  ],
})
export class ExpenseReportsModule {}
