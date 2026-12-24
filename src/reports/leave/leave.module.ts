import { Module } from '@nestjs/common';
import { AuthModule } from 'src/auth/auth.module';
import { LeaveReportController } from './leave-report.controller';
import { LeaveReportFilterController } from './leave-report-filter.controller';
import { DatabaseModule } from 'src/database/database.module';
import { BusinessUnitFilterService } from './services/filters/business-unit-filter.service';
import { DepartmentFilterService } from './services/filters/department-filter.service';
import { LeavePlanFilterService } from './services/filters/leave-plan-filter.service';
import { LeaveTypeFilterService } from './services/filters/leave-type-filter.service';
import { LocationFilterService } from './services/filters/location-filter.service';
import { RejectedLeaveListService } from './services/rejected-leave-list.service';
import { LeaveCarryoverListService } from './services/leave-carryover-list.service';
import { LeaveBalanceListService } from './services/leave-balance-list.service';
import { LeaveRequestListService } from './services/leave-request-list.service';
import { HourlyLeaveRequestListService } from './services/hourly-leave-request-list.service';
import { LeaveExpiryListService } from './services/leave-expiry-list.service';
import { CompOffRequestListService } from './services/compoff-request-list.service';
import { LeaveAccruedListService } from './services/leave-accrued-list.service';
import { LeaveConsumedListService } from './services/leave-consumed-list.service';
import { LeaveOpeningClosingListService } from './services/leave-opening-closing-list.service';
import { LeaveBalanceYtdListService } from './services/leave-balance-ytd-list.service';
import { LeaveNegativeBalanceListService } from './services/leave-negative-balance-list.service';
import { TeamLeaveBalancesListService } from './services/team-leave-balances-list.service';
import { LeaveUnplannedRequestListService } from './services/leave-unplanned-request-list.service';
import { LeaveScheduleService } from './services/leave-schedule.service';

@Module({
  imports: [AuthModule, DatabaseModule],
  controllers: [LeaveReportController, LeaveReportFilterController],
  providers: [
    BusinessUnitFilterService,
    DepartmentFilterService,
    LeavePlanFilterService,
    LeaveTypeFilterService,
    LocationFilterService,
    RejectedLeaveListService,
    LeaveCarryoverListService,
    LeaveBalanceListService,
    LeaveRequestListService,
    HourlyLeaveRequestListService,
    LeaveExpiryListService,
    CompOffRequestListService,
    LeaveAccruedListService,
    LeaveConsumedListService,
    LeaveOpeningClosingListService,
    LeaveBalanceYtdListService,
    LeaveNegativeBalanceListService,
    TeamLeaveBalancesListService,
    LeaveUnplannedRequestListService,
    LeaveScheduleService,
  ],
  exports: [],
})
export class LeaveModule {}
