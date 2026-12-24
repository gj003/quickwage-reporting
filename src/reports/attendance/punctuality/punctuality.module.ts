import { Module } from '@nestjs/common';
import { AuthModule } from 'src/auth/auth.module';
import { DatabaseModule } from 'src/database/database.module';
import { ReportsSharedModule } from '../../services/reports-shared.module';
import { PunctualityReportController } from './punctuality-report.controller';
import { AvgWorkHoursService } from './services/avg-work-hours.service';

@Module({
  imports: [AuthModule, DatabaseModule, ReportsSharedModule],
  controllers: [PunctualityReportController],
  providers: [AvgWorkHoursService],
  exports: [],
})
export class PunctualityModule {}
