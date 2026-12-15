import { Module } from '@nestjs/common';
import { AuthModule } from '../../auth/auth.module.js';
import { DatabaseModule } from '../../database/database.module.js';
import { PermissionGuard } from '../../auth/permission.guard.js';
import { EmployeeReportsController } from './employee-reports.controller.js';

@Module({
  imports: [AuthModule, DatabaseModule],
  controllers: [EmployeeReportsController],
  providers: [PermissionGuard],
})
export class EmployeeReportsModule {}
