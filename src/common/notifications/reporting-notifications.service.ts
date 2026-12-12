import { BadRequestException, Injectable, Logger } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { JwtService } from '@nestjs/jwt';
import { ReportingPushDeviceEntity } from '../../database/entities/reporting-push-device.entity.js';
import { UserNotificationEntity } from '../../database/entities/user-notification.entity.js';
import { UserEntity } from '../../database/entities/user.entity.js';
import { FirebaseProviderService } from './firebase-provider.service.js';
import type {
  NotificationRecipient,
  PushMessage,
  RegisterNotificationDeviceDto,
} from './notification.dto.js';
export type { NotificationRecipient, PushMessage } from './notification.dto.js';
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
@Injectable()
export class ReportingNotificationsService {
  private readonly logger = new Logger(ReportingNotificationsService.name);
  constructor(
    private readonly db: DataSource,
    private readonly jwt: JwtService,
    private readonly firebase: FirebaseProviderService,
  ) {}
  async resolveRecipient(authorization?: string): Promise<NotificationRecipient | null> {
    const secret = process.env.NOTIFICATIONS_JWT_SECRET;
    if (!secret || secret.length < 32 || !authorization?.startsWith('Bearer ')) return null;
    try {
      const claims = await this.jwt.verifyAsync(authorization.slice(7), {
        secret,
        algorithms: ['HS256'],
      });
      if (!uuid.test(claims.user_id ?? '') || typeof claims.exp !== 'number') return null;
      const user = await this.db
        .getRepository(UserEntity)
        .findOne({ where: { user_id: claims.user_id, isActive: true } });
      if (
        !user ||
        !uuid.test(user.company_id ?? '') ||
        ['INACTIVE', 'SUSPENDED'].includes(user.active_status)
      )
        return null;
      return { user_id: user.user_id, company_id: user.company_id };
    } catch {
      return null;
    }
  }
  async register(recipient: NotificationRecipient, dto: RegisterNotificationDeviceDto) {
    await this.db.transaction(async (manager) => {
      await manager.query("SELECT pg_advisory_xact_lock(hashtext('reporting-push-registration'))");
      const repo = manager.getRepository(ReportingPushDeviceEntity);
      // An FCM token and browser installation belong to only the current account, even after soft deletion.
      await repo
        .createQueryBuilder()
        .delete()
        .where('token = :token OR device_id = :id', { token: dto.token, id: dto.device_id })
        .execute();
      if ((await repo.count({ where: recipient })) >= 20)
        throw new BadRequestException('Maximum of 20 notification devices reached.');
      await repo.save(
        repo.create({
          ...recipient,
          device_id: dto.device_id,
          token: dto.token,
          platform: dto.platform,
          label: dto.label,
        }),
      );
    });
    return { device_id: dto.device_id, platform: dto.platform, label: dto.label };
  }
  async devices(recipient: NotificationRecipient, page: number, limit: number) {
    const [list, total] = await this.db.getRepository(ReportingPushDeviceEntity).findAndCount({
      where: recipient,
      select: { device_id: true, platform: true, label: true },
      order: { created_at: 'DESC' },
      skip: (page - 1) * limit,
      take: limit,
    });
    return { list, total, page, limit, pages: Math.ceil(total / limit) };
  }
  async revoke(recipient: NotificationRecipient, device_id: string) {
    await this.db.getRepository(ReportingPushDeviceEntity).softDelete({ ...recipient, device_id });
  }
  async inbox(recipient: NotificationRecipient, page: number, limit: number) {
    const [list, total] = await this.db.getRepository(UserNotificationEntity).findAndCount({
      where: { ...recipient, module: 'REPORTING' },
      order: { created_at: 'DESC' },
      skip: (page - 1) * limit,
      take: limit,
    });
    return { list, total, page, limit, pages: Math.ceil(total / limit) };
  }
  async markRead(recipient: NotificationRecipient, id: string) {
    await this.db
      .getRepository(UserNotificationEntity)
      .update(
        { ...recipient, module: 'REPORTING', user_notifications_id: id },
        { read_at: new Date() },
      );
  }
  async sendPushNotification(recipient: NotificationRecipient, message: PushMessage) {
    if (
      !uuid.test(recipient.user_id) ||
      !uuid.test(recipient.company_id) ||
      !message.title?.trim() ||
      message.title.length > 255 ||
      (message.body?.length ?? 0) > 1000 ||
      (message.action_link &&
        // eslint-disable-next-line no-control-regex -- intentionally reject control characters in action_link
        (!/^\/(?!\/)[^\\\x00-\x1f]*$/.test(message.action_link) ||
          message.action_link.length > 255))
    )
      throw new BadRequestException('Invalid notification recipient or message.');
    const user = await this.db
      .getRepository(UserEntity)
      .findOne({ where: { ...recipient, isActive: true } });
    if (!user || ['INACTIVE', 'SUSPENDED'].includes(user.active_status))
      throw new BadRequestException('Notification recipient is not active in this company.');
    const repo = this.db.getRepository(UserNotificationEntity);
    const item = await repo.save(
      repo.create({
        ...recipient,
        module: 'REPORTING',
        title: message.title,
        action_link: message.action_link,
      }),
    );
    const result = {
      notification_id: item.user_notifications_id,
      status: 'disabled',
      sent: 0,
      failed: 0,
    };
    if (!this.firebase.enabled()) return result;
    const devices = await this.db
      .getRepository(ReportingPushDeviceEntity)
      .find({ where: recipient, select: { device_id: true, token: true } });
    if (!devices.length) return { ...result, status: 'no_devices' };
    try {
      const delivery = await this.firebase.send({
        tokens: devices.map((device) => device.token),
        data: {
          notification_id: item.user_notifications_id,
          ...recipient,
          title: message.title,
          body: message.body ?? '',
          module: 'REPORTING',
          action_link: message.action_link ?? '/admin/reports',
        },
      });
      for (let i = 0; i < delivery.responses.length; i++)
        if (
          [
            'messaging/registration-token-not-registered',
            'messaging/invalid-registration-token',
          ].includes(delivery.responses[i].error?.code ?? '')
        )
          await this.db
            .getRepository(ReportingPushDeviceEntity)
            .softDelete({ ...recipient, device_id: devices[i].device_id, token: devices[i].token });
      return {
        ...result,
        status: delivery.failureCount ? (delivery.successCount ? 'partial' : 'failed') : 'sent',
        sent: delivery.successCount,
        failed: delivery.failureCount,
      };
    } catch {
      this.logger.warn('Firebase reporting delivery failed; inbox retained');
      return { ...result, status: 'failed', failed: devices.length };
    }
  }
  async reportReady(recipient: NotificationRecipient) {
    return this.sendPushNotification(recipient, {
      title: 'Your report is ready',
      body: 'Open QuickWage to view your report.',
      action_link: '/admin/reports',
    });
  }
}
