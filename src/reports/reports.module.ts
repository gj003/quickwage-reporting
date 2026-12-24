import { ReportingNotificationsModule } from '../common/notifications/reporting-notifications.module';
import { Module } from '@nestjs/common';
import { ReportsController } from './reports.controller';
import { LeaveModule } from './leave/leave.module';
import { EmployeeReportsModule } from './employee/employee-reports.module.js';
import { ReportsSharedModule } from './services/reports-shared.module';
import { ExpenseReportsModule } from './expense/expense-reports.module';
import { HelpdeskReportsModule } from './helpdesk/helpdesk-reports.module';
import { AssetReportsModule } from './assets/asset-reports.module';
import { AttendanceReportsModule } from './attendance/attendance-reports.module';

@Module({
  imports: [
    ReportsSharedModule,
    LeaveModule,
    EmployeeReportsModule,
    ExpenseReportsModule,
    HelpdeskReportsModule,
    AssetReportsModule,
    AttendanceReportsModule,
    ReportingNotificationsModule,
  ],
  controllers: [ReportsController],
  providers: [],
  exports: [],
})
export class ReportsModule {}
