import { Module } from '@nestjs/common';
import { AuthModule } from 'src/auth/auth.module';
import { PermissionGuard } from 'src/auth/permission.guard';
import { DatabaseModule } from 'src/database/database.module';
import { createReportPlatformController } from '../platform/report-platform.controller';
import { ReportPlatformModule } from '../platform/report-platform.module';
import { EXPENSE_REPORT_PERMISSION, REPORT_MODULE_EXPENSE } from './dto/expense-report.dto';
import { ExpenseReportService } from './expense-report.service';
import { ExpenseReportsController } from './expense-reports.controller';

export const ExpenseReportPlatformController = createReportPlatformController({
  module: REPORT_MODULE_EXPENSE,
  basePath: 'reports/expenses',
  permission: EXPENSE_REPORT_PERMISSION,
  tag: 'reports >> expenses',
  name: 'Expense',
});

@Module({
  imports: [AuthModule, DatabaseModule, ReportPlatformModule],
  controllers: [ExpenseReportPlatformController, ExpenseReportsController],
  providers: [PermissionGuard, ExpenseReportService],
})
export class ExpenseReportsModule {}
