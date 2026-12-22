import { Module } from '@nestjs/common';
import { AuthModule } from 'src/auth/auth.module';
import { PermissionGuard } from 'src/auth/permission.guard';
import { DatabaseModule } from 'src/database/database.module';
import { createReportPlatformController } from '../platform/report-platform.controller';
import { ReportPlatformModule } from '../platform/report-platform.module';
import {
  COMPONENT_CLAIM_REPORT_PERMISSION,
  REPORT_MODULE_COMPONENT_CLAIM,
} from './dto/component-claim-report.dto';
import { ComponentClaimReportService } from './component-claim-report.service';
import { ComponentClaimReportsController } from './component-claim-reports.controller';

/** Columns, downloads (in-progress + notification), saved views and schedules. */
export const ComponentClaimReportPlatformController = createReportPlatformController({
  module: REPORT_MODULE_COMPONENT_CLAIM,
  basePath: 'reports/component-claims',
  permission: COMPONENT_CLAIM_REPORT_PERMISSION,
  tag: 'reports >> component claims',
  name: 'Component Claim',
});

@Module({
  imports: [AuthModule, DatabaseModule, ReportPlatformModule],
  controllers: [ComponentClaimReportPlatformController, ComponentClaimReportsController],
  providers: [PermissionGuard, ComponentClaimReportService],
})
export class ComponentClaimReportsModule {}
