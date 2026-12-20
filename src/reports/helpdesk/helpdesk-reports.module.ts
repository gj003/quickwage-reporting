import { Module } from '@nestjs/common';
import { AuthModule } from 'src/auth/auth.module';
import { PermissionGuard } from 'src/auth/permission.guard';
import { DatabaseModule } from 'src/database/database.module';
import { createReportPlatformController } from '../platform/report-platform.controller';
import { ReportPlatformModule } from '../platform/report-platform.module';
import { HELPDESK_REPORT_PERMISSION, REPORT_MODULE_HELPDESK } from './dto/helpdesk-report.dto';
import { HelpdeskReportService } from './helpdesk-report.service';
import { HelpdeskReportsController } from './helpdesk-reports.controller';

/** Columns, downloads (in-progress + notification), saved views and schedules. */
export const HelpdeskReportPlatformController = createReportPlatformController({
  module: REPORT_MODULE_HELPDESK,
  basePath: 'reports/helpdesk',
  permission: HELPDESK_REPORT_PERMISSION,
  tag: 'reports >> helpdesk',
  name: 'Helpdesk',
});

@Module({
  imports: [AuthModule, DatabaseModule, ReportPlatformModule],
  controllers: [HelpdeskReportPlatformController, HelpdeskReportsController],
  providers: [PermissionGuard, HelpdeskReportService],
})
export class HelpdeskReportsModule {}
