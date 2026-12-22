import { Module } from '@nestjs/common';
import { AuthModule } from 'src/auth/auth.module';
import { PermissionGuard } from 'src/auth/permission.guard';
import { DatabaseModule } from 'src/database/database.module';
import { createReportPlatformController } from '../platform/report-platform.controller';
import { ReportPlatformModule } from '../platform/report-platform.module';
import {
  FULL_FINAL_SETTLEMENT_REPORT_PERMISSION,
  REPORT_MODULE_FULL_FINAL_SETTLEMENT,
} from './dto/full-final-settlement-report.dto';
import { FullFinalSettlementReportService } from './full-final-settlement-report.service';
import { FullFinalSettlementReportsController } from './full-final-settlement-reports.controller';

/** Columns, downloads (in-progress + notification), saved views and schedules. */
export const FullFinalSettlementReportPlatformController = createReportPlatformController({
  module: REPORT_MODULE_FULL_FINAL_SETTLEMENT,
  basePath: 'reports/full-final-settlement',
  permission: FULL_FINAL_SETTLEMENT_REPORT_PERMISSION,
  tag: 'reports >> full and final settlement',
  name: 'Full and Final Settlement',
});

@Module({
  imports: [AuthModule, DatabaseModule, ReportPlatformModule],
  controllers: [FullFinalSettlementReportPlatformController, FullFinalSettlementReportsController],
  providers: [PermissionGuard, FullFinalSettlementReportService],
})
export class FullFinalSettlementReportsModule {}
