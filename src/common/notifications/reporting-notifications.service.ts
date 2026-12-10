import { Injectable, Logger } from '@nestjs/common';

export interface NotificationRecipient {
  company_id: string;
  user_id: string;
}
export interface PushMessage {
  title: string;
  body?: string;
  action_link?: string;
}
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

@Injectable()
export class ReportingNotificationsService {
  private readonly logger = new Logger(ReportingNotificationsService.name);

  private configuration() {
    if (process.env.REPORTING_PUSH_ENABLED !== 'true') return null;
    try {
      const base = new URL(process.env.HRMS_NOTIFICATIONS_BASE_URL ?? '');
      const token = process.env.HRMS_NOTIFICATION_SERVICE_TOKEN ?? '';
      if (
        (base.protocol !== 'https:' &&
          !(base.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(base.hostname))) ||
        base.username ||
        base.password ||
        base.search ||
        base.hash ||
        base.pathname !== '/' ||
        !/^[!-~]{32,72}$/.test(token)
      )
        return null;
      return { base, token };
    } catch {
      return null;
    }
  }

  async resolveRecipient(authorization?: string): Promise<NotificationRecipient | null> {
    const config = this.configuration();
    if (!config || !authorization?.startsWith('Bearer ')) return null;
    try {
      const response = await fetch(new URL('/core-hr/employees/user/profile', config.base), {
        headers: { authorization },
        redirect: 'error',
        signal: AbortSignal.timeout(5000),
      });
      if (!response.ok) return null;
      const envelope = await response.json();
      const profile = envelope?.response?.response;
      if (!uuid.test(profile?.user_id ?? '') || !uuid.test(profile?.company?.company_id ?? ''))
        return null;
      return { user_id: profile.user_id, company_id: profile.company.company_id };
    } catch {
      return null;
    }
  }

  /** Server-side utility. Recipient must come from authenticated identity or a trusted job. No automatic retries. */
  async sendPushNotification(recipient: NotificationRecipient, message: PushMessage) {
    const config = this.configuration();
    if (!config) return { status: 'disabled' as const };
    if (!uuid.test(recipient.company_id) || !uuid.test(recipient.user_id))
      return { status: 'failed' as const };
    try {
      const response = await fetch(new URL('/internal/notifications/reporting', config.base), {
        method: 'POST',
        redirect: 'error',
        signal: AbortSignal.timeout(5000),
        headers: {
          'Content-Type': 'application/json',
          'x-reporting-notification-token': config.token,
        },
        body: JSON.stringify({
          ...message,
          company_id: recipient.company_id,
          user_id: recipient.user_id,
        }),
      });
      if (!response.ok) throw new Error('delivery rejected');
      const envelope = await response.json();
      const delivery = envelope?.response ?? envelope;
      if (!uuid.test(delivery?.notification_id ?? '')) throw new Error('invalid response');
      return {
        status: 'accepted' as const,
        notification_id: delivery.notification_id,
        push_status: delivery.status,
      };
    } catch {
      this.logger.warn('Reporting notification delivery was not confirmed');
      return { status: 'failed' as const };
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
