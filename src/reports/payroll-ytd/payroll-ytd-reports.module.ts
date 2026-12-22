import { Module } from '@nestjs/common';
import { AuthModule } from 'src/auth/auth.module';
import { PermissionGuard } from 'src/auth/permission.guard';
import { DatabaseModule } from 'src/database/database.module';
import { createReportPlatformController } from '../platform/report-platform.controller';
import { ReportPlatformModule } from '../platform/report-platform.module';
import {
  PAYROLL_YTD_REPORT_PERMISSION,
  REPORT_MODULE_PAYROLL_YTD,
} from './dto/payroll-ytd-report.dto';
import { PayrollYtdReportService } from './payroll-ytd-report.service';
import { PayrollYtdReportsController } from './payroll-ytd-reports.controller';

/** Columns, downloads (in-progress + notification), saved views and schedules. */
export const PayrollYtdReportPlatformController = createReportPlatformController({
  module: REPORT_MODULE_PAYROLL_YTD,
  basePath: 'reports/payroll-ytd',
  permission: PAYROLL_YTD_REPORT_PERMISSION,
  tag: 'reports >> payroll ytd',
  name: 'Payroll YTD',
});

@Module({
  imports: [AuthModule, DatabaseModule, ReportPlatformModule],
  controllers: [PayrollYtdReportPlatformController, PayrollYtdReportsController],
  providers: [PermissionGuard, PayrollYtdReportService],
})
export class PayrollYtdReportsModule {}
