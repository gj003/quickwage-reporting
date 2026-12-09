import type { MailModuleOptions } from '../common/mail/mail.types';

export const mailConfig = (): MailModuleOptions => ({
  region: process.env.AWS_SES_REGION ?? process.env.AWS_REGION ?? 'us-east-1',
  accessKeyId: process.env.AWS_ACCESS_KEY_ID,
  secretAccessKey: process.env.AWS_SECRET_ACCESS_KEY,
  defaultFrom: process.env.MAIL_FROM ?? 'no-reply@quickwage.in',
  templatesDir: process.env.MAIL_TEMPLATES_DIR,
});
