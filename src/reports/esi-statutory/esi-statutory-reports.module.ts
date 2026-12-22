import { Module } from '@nestjs/common';
import { AuthModule } from 'src/auth/auth.module';
import { PermissionGuard } from 'src/auth/permission.guard';
import { DatabaseModule } from 'src/database/database.module';
import { createReportPlatformController } from '../platform/report-platform.controller';
import { ReportPlatformModule } from '../platform/report-platform.module';
import {
  ESI_STATUTORY_REPORT_PERMISSION,
  REPORT_MODULE_ESI_STATUTORY,
} from './dto/esi-statutory-report.dto';
import { EsiStatutoryReportService } from './esi-statutory-report.service';
import { EsiStatutoryReportsController } from './esi-statutory-reports.controller';

/** Columns, downloads (in-progress + notification), saved views and schedules. */
export const EsiStatutoryReportPlatformController = createReportPlatformController({
  module: REPORT_MODULE_ESI_STATUTORY,
  basePath: 'reports/esi-statutory',
  permission: ESI_STATUTORY_REPORT_PERMISSION,
  tag: 'reports >> esi statutory forms',
  name: 'ESI Statutory Forms',
});

@Module({
  imports: [AuthModule, DatabaseModule, ReportPlatformModule],
  controllers: [EsiStatutoryReportPlatformController, EsiStatutoryReportsController],
  providers: [PermissionGuard, EsiStatutoryReportService],
})
export class EsiStatutoryReportsModule {}
