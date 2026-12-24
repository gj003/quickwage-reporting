import { Module } from '@nestjs/common';
import { AuthModule } from 'src/auth/auth.module';
import { DatabaseModule } from 'src/database/database.module';
import { ReportsSharedModule } from '../services/reports-shared.module';
import { AttendanceReportController } from './attendance-report.controller';
import { AttendanceExceptionListService } from './services/attendance-exception-list.service';
import { AttendanceSummaryService } from './services/attendance-summary.service';
import { PunctualityModule } from './punctuality/punctuality.module';

@Module({
  imports: [AuthModule, DatabaseModule, ReportsSharedModule, PunctualityModule],
  controllers: [AttendanceReportController],
  providers: [AttendanceExceptionListService, AttendanceSummaryService],
  exports: [],
})
export class AttendanceReportsModule {}
