import { Module } from '@nestjs/common';
import { AuthModule } from 'src/auth/auth.module';
import { LeaveReportController } from './leave-report.controller';
import { DatabaseModule } from 'src/database/database.module';
import { RejectedLeaveListService } from './services/rejected-leave-list.service';
import { LeaveCarryoverListService } from './services/leave-carryover-list.service';
import { LeaveBalanceListService } from './services/leave-balance-list.service';
import { LeaveRequestListService } from './services/leave-request-list.service';
import { HourlyLeaveRequestListService } from './services/hourly-leave-request-list.service';
import { LeaveExpiryListService } from './services/leave-expiry-list.service';
import { CompOffRequestListService } from './services/compoff-request-list.service';

@Module({
  imports: [AuthModule, DatabaseModule],
  controllers: [LeaveReportController],
  providers: [
    RejectedLeaveListService,
    LeaveCarryoverListService,
    LeaveBalanceListService,
    LeaveRequestListService,
    HourlyLeaveRequestListService,
    LeaveExpiryListService,
    CompOffRequestListService,
  ],
  exports: [],
})
export class LeaveModule {}
