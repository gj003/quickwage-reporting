import { Module } from '@nestjs/common';
import { AuthModule } from 'src/auth/auth.module';
import { PermissionGuard } from 'src/auth/permission.guard';
import { DatabaseModule } from 'src/database/database.module';
import { createReportPlatformController } from '../platform/report-platform.controller';
import { ReportPlatformModule } from '../platform/report-platform.module';
import {
  PAYROLL_RUN_REPORT_PERMISSION,
  REPORT_MODULE_PAYROLL_RUN,
} from './dto/payroll-run-report.dto';
import { PayrollRunReportService } from './payroll-run-report.service';
import { PayrollRunReportsController } from './payroll-run-reports.controller';

/** Columns, downloads (in-progress + notification), saved views and schedules. */
export const PayrollRunReportPlatformController = createReportPlatformController({
  module: REPORT_MODULE_PAYROLL_RUN,
  basePath: 'reports/payroll-run',
  permission: PAYROLL_RUN_REPORT_PERMISSION,
  tag: 'reports >> payroll run',
  name: 'Payroll Run',
});

@Module({
  imports: [AuthModule, DatabaseModule, ReportPlatformModule],
  controllers: [PayrollRunReportPlatformController, PayrollRunReportsController],
  providers: [PermissionGuard, PayrollRunReportService],
})
export class PayrollRunReportsModule {}
