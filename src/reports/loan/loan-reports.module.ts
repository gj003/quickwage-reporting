import { Module } from '@nestjs/common';
import { AuthModule } from 'src/auth/auth.module';
import { PermissionGuard } from 'src/auth/permission.guard';
import { DatabaseModule } from 'src/database/database.module';
import { createReportPlatformController } from '../platform/report-platform.controller';
import { ReportPlatformModule } from '../platform/report-platform.module';
import { LOAN_REPORT_PERMISSION, REPORT_MODULE_LOAN } from './dto/loan-report.dto';
import { LoanReportService } from './loan-report.service';
import { LoanReportsController } from './loan-reports.controller';

/** Columns, downloads (in-progress + notification), saved views and schedules. */
export const LoanReportPlatformController = createReportPlatformController({
  module: REPORT_MODULE_LOAN,
  basePath: 'reports/loans',
  permission: LOAN_REPORT_PERMISSION,
  tag: 'reports >> loans',
  name: 'Loan Reports',
});

@Module({
  imports: [AuthModule, DatabaseModule, ReportPlatformModule],
  controllers: [LoanReportPlatformController, LoanReportsController],
  providers: [PermissionGuard, LoanReportService],
})
export class LoanReportsModule {}
