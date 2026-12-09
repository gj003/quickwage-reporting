export interface MailAttachment {
  filename: string;
  content?: Buffer | string;
  path?: string;
  contentType?: string;
  encoding?: BufferEncoding;
  cid?: string;
}

export interface MailTemplate {
  name: string;
  context?: Record<string, unknown>;
}

export interface SendMailOptions {
  to: string | string[];
  cc?: string | string[];
  bcc?: string | string[];
  subject: string;
  html?: string;
  text?: string;
  template?: MailTemplate;
  attachments?: MailAttachment[];
  from?: string;
  replyTo?: string | string[];
}

export interface MailModuleOptions {
  region: string;
  accessKeyId?: string;
  secretAccessKey?: string;
  defaultFrom: string;
  templatesDir?: string;
}
