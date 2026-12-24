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
import { PayrollReportsModule } from './payroll/payroll-reports.module';
import { PayrollRunReportsModule } from './payroll-run/payroll-run-reports.module';
import { ComponentClaimReportsModule } from './component-claim/component-claim-reports.module';
import { PayrollYtdReportsModule } from './payroll-ytd/payroll-ytd-reports.module';
import { IncomeTaxReportsModule } from './income-tax/income-tax-reports.module';
import { PfStatutoryReportsModule } from './pf-statutory/pf-statutory-reports.module';
import { EsiStatutoryReportsModule } from './esi-statutory/esi-statutory-reports.module';
import { ProfessionalTaxReportsModule } from './professional-tax/professional-tax-reports.module';
import { GccStatutoryReportsModule } from './gcc-statutory/gcc-statutory-reports.module';
import { LoanReportsModule } from './loan/loan-reports.module';
import { FullFinalSettlementReportsModule } from './full-final-settlement/full-final-settlement-reports.module';
import { HiringReportsModule } from './hiring/hiring-reports.module';

@Module({
  imports: [
    ReportsSharedModule,
    LeaveModule,
    EmployeeReportsModule,
    ExpenseReportsModule,
    HelpdeskReportsModule,
    AssetReportsModule,
    AttendanceReportsModule,
    PayrollReportsModule,
    PayrollRunReportsModule,
    ComponentClaimReportsModule,
    PayrollYtdReportsModule,
    IncomeTaxReportsModule,
    PfStatutoryReportsModule,
    EsiStatutoryReportsModule,
    ProfessionalTaxReportsModule,
    GccStatutoryReportsModule,
    LoanReportsModule,
    FullFinalSettlementReportsModule,
    HiringReportsModule,
    ReportingNotificationsModule,
  ],
  controllers: [ReportsController],
  providers: [],
  exports: [],
})
export class ReportsModule {}
