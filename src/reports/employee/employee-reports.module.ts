import { Module } from '@nestjs/common';
import { AuthModule } from '../../auth/auth.module.js';
import { DatabaseModule } from '../../database/database.module.js';
import { PermissionGuard } from '../../auth/permission.guard.js';
import { createReportPlatformController } from '../platform/report-platform.controller';
import { ReportPlatformModule } from '../platform/report-platform.module';
import { EMPLOYEE_REPORT_PERMISSION } from './employee-report-scope.js';
import { EmployeeReportService, REPORT_MODULE_EMPLOYEES } from './employee-report.service.js';
import { EmployeeCustomReportController } from './custom/employee-custom-report.controller.js';
import { EmployeeCustomReportExportService } from './custom/employee-custom-report-export.service.js';
import { EmployeeCustomReportService } from './custom/employee-custom-report.service.js';
import { EmployeeReportsController } from './employee-reports.controller.js';
import { EmployeeReportShortcutController } from './shortcuts/employee-report-shortcut.controller.js';
import { EmployeeReportShortcutService } from './shortcuts/employee-report-shortcut.service.js';

/** Columns, background downloads, saved views and schedules for employee reports. */
export const EmployeeReportPlatformController = createReportPlatformController({
  module: REPORT_MODULE_EMPLOYEES,
  basePath: 'reports/employees',
  permission: EMPLOYEE_REPORT_PERMISSION,
  tag: 'reports >> employees',
  name: 'Employee',
});

@Module({
  imports: [AuthModule, DatabaseModule, ReportPlatformModule],
  controllers: [
    EmployeeCustomReportController,
    EmployeeReportShortcutController,
    EmployeeReportPlatformController,
    EmployeeReportsController,
  ],
  providers: [
    PermissionGuard,
    EmployeeReportService,
    EmployeeCustomReportService,
    EmployeeCustomReportExportService,
    EmployeeReportShortcutService,
  ],
})
export class EmployeeReportsModule {}
