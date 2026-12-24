import { Module } from '@nestjs/common';
import { AuthModule } from 'src/auth/auth.module';
import { PermissionGuard } from 'src/auth/permission.guard';
import { DatabaseModule } from 'src/database/database.module';
import { createReportPlatformController } from '../platform/report-platform.controller';
import { ReportPlatformModule } from '../platform/report-platform.module';
import { HIRING_REPORT_PERMISSION, REPORT_MODULE_HIRING } from './dto/hiring-report.dto';
import { HiringReportService } from './hiring-report.service';
import { HiringReportsController } from './hiring-reports.controller';

/** Columns, downloads (in-progress + notification), saved views and schedules. */
export const HiringReportPlatformController = createReportPlatformController({
  module: REPORT_MODULE_HIRING,
  basePath: 'reports/hiring',
  permission: HIRING_REPORT_PERMISSION,
  tag: 'reports >> hiring',
  name: 'Hiring Insights',
});

@Module({
  imports: [AuthModule, DatabaseModule, ReportPlatformModule],
  controllers: [HiringReportPlatformController, HiringReportsController],
  providers: [PermissionGuard, HiringReportService],
})
export class HiringReportsModule {}
