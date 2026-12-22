import { Module } from '@nestjs/common';
import { AuthModule } from 'src/auth/auth.module';
import { PermissionGuard } from 'src/auth/permission.guard';
import { DatabaseModule } from 'src/database/database.module';
import { createReportPlatformController } from '../platform/report-platform.controller';
import { ReportPlatformModule } from '../platform/report-platform.module';
import {
  PROFESSIONAL_TAX_REPORT_PERMISSION,
  REPORT_MODULE_LWF_STATUTORY,
  REPORT_MODULE_PROFESSIONAL_TAX,
} from './dto/professional-tax-report.dto';
import { LwfReportService, ProfessionalTaxReportService } from './professional-tax-report.service';
import {
  LwfReportsController,
  ProfessionalTaxReportsController,
} from './professional-tax-reports.controller';

/** Columns, downloads (in-progress + notification), saved views and schedules. */
export const ProfessionalTaxReportPlatformController = createReportPlatformController({
  module: REPORT_MODULE_PROFESSIONAL_TAX,
  basePath: 'reports/professional-tax',
  permission: PROFESSIONAL_TAX_REPORT_PERMISSION,
  tag: 'reports >> professional tax',
  name: 'Professional Tax',
});

export const LwfReportPlatformController = createReportPlatformController({
  module: REPORT_MODULE_LWF_STATUTORY,
  basePath: 'reports/lwf-statutory',
  permission: PROFESSIONAL_TAX_REPORT_PERMISSION,
  tag: 'reports >> lwf statutory forms',
  name: 'LWF Statutory Forms',
});

@Module({
  imports: [AuthModule, DatabaseModule, ReportPlatformModule],
  controllers: [
    ProfessionalTaxReportPlatformController,
    ProfessionalTaxReportsController,
    LwfReportPlatformController,
    LwfReportsController,
  ],
  providers: [PermissionGuard, ProfessionalTaxReportService, LwfReportService],
})
export class ProfessionalTaxReportsModule {}
