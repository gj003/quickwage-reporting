import { Module } from '@nestjs/common';
import { AuthModule } from 'src/auth/auth.module';
import { PermissionGuard } from 'src/auth/permission.guard';
import { DatabaseModule } from 'src/database/database.module';
import { createReportPlatformController } from '../platform/report-platform.controller';
import { ReportPlatformModule } from '../platform/report-platform.module';
import { PAYROLL_REPORT_PERMISSION, REPORT_MODULE_PAYROLL } from './dto/payroll-report.dto';
import { PayrollReportService } from './payroll-report.service';
import { PayrollReportsController } from './payroll-reports.controller';

/** Columns, downloads (in-progress + notification), saved views and schedules. */
export const PayrollReportPlatformController = createReportPlatformController({
  module: REPORT_MODULE_PAYROLL,
  basePath: 'reports/payroll',
  permission: PAYROLL_REPORT_PERMISSION,
  tag: 'reports >> payroll',
  name: 'Payroll',
});

@Module({
  imports: [AuthModule, DatabaseModule, ReportPlatformModule],
  controllers: [PayrollReportPlatformController, PayrollReportsController],
  providers: [PermissionGuard, PayrollReportService],
})
export class PayrollReportsModule {}
