import { Module } from '@nestjs/common';
import { AuthModule } from 'src/auth/auth.module';
import { PermissionGuard } from 'src/auth/permission.guard';
import { DatabaseModule } from 'src/database/database.module';
import { createReportPlatformController } from '../platform/report-platform.controller';
import { ReportPlatformModule } from '../platform/report-platform.module';
import {
  GCC_STATUTORY_REPORT_PERMISSION,
  REPORT_MODULE_GCC_STATUTORY,
} from './dto/gcc-statutory-report.dto';
import { GccStatutoryReportService } from './gcc-statutory-report.service';
import { GccStatutoryReportsController } from './gcc-statutory-reports.controller';

/** Columns, downloads (in-progress + notification), saved views and schedules. */
export const GccStatutoryReportPlatformController = createReportPlatformController({
  module: REPORT_MODULE_GCC_STATUTORY,
  basePath: 'reports/gcc-statutory',
  permission: GCC_STATUTORY_REPORT_PERMISSION,
  tag: 'reports >> gcc statutory contributions',
  name: 'Statutory Contribution Reports (GCC)',
});

@Module({
  imports: [AuthModule, DatabaseModule, ReportPlatformModule],
  controllers: [GccStatutoryReportPlatformController, GccStatutoryReportsController],
  providers: [PermissionGuard, GccStatutoryReportService],
})
export class GccStatutoryReportsModule {}
