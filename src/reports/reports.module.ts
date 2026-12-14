import { Module } from '@nestjs/common';
import { ReportsController } from './reports.controller.js';
import { ReportService } from './report.service.js';
import { EmployeeReportsController } from './employee/employee-reports.controller.js';

@Module({
  controllers: [ReportsController, EmployeeReportsController],
  providers: [ReportService],
  exports: [ReportService],
})
export class ReportsModule {}
