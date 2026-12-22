import { Module } from '@nestjs/common';
import { AuthModule } from 'src/auth/auth.module';
import { PermissionGuard } from 'src/auth/permission.guard';
import { DatabaseModule } from 'src/database/database.module';
import { createReportPlatformController } from '../platform/report-platform.controller';
import { ReportPlatformModule } from '../platform/report-platform.module';
import {
  INCOME_TAX_REPORT_PERMISSION,
  REPORT_MODULE_INCOME_TAX,
  REPORT_MODULE_PAYROLL_AUDIT,
} from './dto/income-tax-report.dto';
import { IncomeTaxReportService, PayrollAuditReportService } from './income-tax-report.service';
import {
  IncomeTaxReportsController,
  PayrollAuditReportsController,
} from './income-tax-reports.controller';

/** Columns, downloads (in-progress + notification), saved views and schedules. */
export const IncomeTaxReportPlatformController = createReportPlatformController({
  module: REPORT_MODULE_INCOME_TAX,
  basePath: 'reports/income-tax',
  permission: INCOME_TAX_REPORT_PERMISSION,
  tag: 'reports >> income tax',
  name: 'Income Tax',
});

export const PayrollAuditReportPlatformController = createReportPlatformController({
  module: REPORT_MODULE_PAYROLL_AUDIT,
  basePath: 'reports/payroll-audit',
  permission: INCOME_TAX_REPORT_PERMISSION,
  tag: 'reports >> payroll audit',
  name: 'Payroll Audit',
});

@Module({
  imports: [AuthModule, DatabaseModule, ReportPlatformModule],
  controllers: [
    IncomeTaxReportPlatformController,
    IncomeTaxReportsController,
    PayrollAuditReportPlatformController,
    PayrollAuditReportsController,
  ],
  providers: [PermissionGuard, IncomeTaxReportService, PayrollAuditReportService],
})
export class IncomeTaxReportsModule {}
