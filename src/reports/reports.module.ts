import { Module } from '@nestjs/common';
import { ReportsController } from './reports.controller';
import { ReportService } from './report.service';
import { AuthModule } from '../auth/auth.module';
import { DatabaseModule } from '../database/database.module';
import { LeaveReportController } from './leave/leave-report.controller';
import { RejectedLeaveListService } from './leave/services/rejected-leave-list.service';

@Module({
  imports: [AuthModule, DatabaseModule],
  controllers: [ReportsController, LeaveReportController],
  providers: [ReportService, RejectedLeaveListService],
  exports: [],
})
export class ReportsModule {}
