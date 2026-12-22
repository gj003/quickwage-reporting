import { Module } from '@nestjs/common';
import { AuthModule } from 'src/auth/auth.module';
import { PermissionGuard } from 'src/auth/permission.guard';
import { DatabaseModule } from 'src/database/database.module';
import { createReportPlatformController } from '../platform/report-platform.controller';
import { ReportPlatformModule } from '../platform/report-platform.module';
import {
  PF_STATUTORY_REPORT_PERMISSION,
  REPORT_MODULE_PF_STATUTORY,
} from './dto/pf-statutory-report.dto';
import { PfStatutoryReportService } from './pf-statutory-report.service';
import { PfStatutoryReportsController } from './pf-statutory-reports.controller';

/** Columns, downloads (in-progress + notification), saved views and schedules. */
export const PfStatutoryReportPlatformController = createReportPlatformController({
  module: REPORT_MODULE_PF_STATUTORY,
  basePath: 'reports/pf-statutory',
  permission: PF_STATUTORY_REPORT_PERMISSION,
  tag: 'reports >> pf statutory forms',
  name: 'PF Statutory Forms',
});

@Module({
  imports: [AuthModule, DatabaseModule, ReportPlatformModule],
  controllers: [PfStatutoryReportPlatformController, PfStatutoryReportsController],
  providers: [PermissionGuard, PfStatutoryReportService],
})
export class PfStatutoryReportsModule {}
