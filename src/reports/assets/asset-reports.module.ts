import { Module } from '@nestjs/common';
import { AuthModule } from 'src/auth/auth.module';
import { PermissionGuard } from 'src/auth/permission.guard';
import { DatabaseModule } from 'src/database/database.module';
import { createReportPlatformController } from '../platform/report-platform.controller';
import { ReportPlatformModule } from '../platform/report-platform.module';
import { ASSET_REPORT_PERMISSION, REPORT_MODULE_ASSETS } from './dto/asset-report.dto';
import { AssetReportService } from './asset-report.service';
import { AssetReportsController } from './asset-reports.controller';

/** Columns, downloads (in-progress + notification), saved views and schedules. */
export const AssetReportPlatformController = createReportPlatformController({
  module: REPORT_MODULE_ASSETS,
  basePath: 'reports/assets',
  permission: ASSET_REPORT_PERMISSION,
  tag: 'reports >> assets',
  name: 'Asset',
});

@Module({
  imports: [AuthModule, DatabaseModule, ReportPlatformModule],
  controllers: [AssetReportPlatformController, AssetReportsController],
  providers: [PermissionGuard, AssetReportService],
})
export class AssetReportsModule {}
