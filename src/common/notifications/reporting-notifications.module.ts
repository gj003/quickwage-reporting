import { Module } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ReportingPushDeviceEntity } from '../../database/entities/reporting-push-device.entity.js';
import { UserNotificationEntity } from '../../database/entities/user-notification.entity.js';
import { ReportingNotificationsService } from './reporting-notifications.service.js';
import { ReportingNotificationsController } from './reporting-notifications.controller.js';
import { FirebaseProviderService } from './firebase-provider.service.js';
@Module({
  imports: [
    JwtModule.register({}),
    TypeOrmModule.forFeature([ReportingPushDeviceEntity, UserNotificationEntity]),
  ],
  controllers: [ReportingNotificationsController],
  providers: [ReportingNotificationsService, FirebaseProviderService],
  exports: [ReportingNotificationsService],
})
export class ReportingNotificationsModule {}
