import { Module } from '@nestjs/common';
import { ReportingNotificationsService } from './reporting-notifications.service.js';
@Module({ providers: [ReportingNotificationsService], exports: [ReportingNotificationsService] })
export class ReportingNotificationsModule {}
