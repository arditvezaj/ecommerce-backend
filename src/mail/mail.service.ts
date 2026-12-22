import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createTransport, type Transporter } from 'nodemailer';

export interface MailMessage {
  to: string;
  subject: string;
  html: string;
  text: string;
  /** Stable Message-ID, so a re-sent copy is recognisable as the same email. */
  messageId?: string;
  attachments?: Array<{
    filename: string;
    content: Buffer;
    contentType: string;
  }>;
}

/**
 * SMTP sender. Unconfigured (no SMTP_HOST) it reports `configured: false` and
 * sends nothing, so local development and tests never hit a real server.
 */
@Injectable()
export class MailService {
  private readonly logger = new Logger(MailService.name);
  private transporter?: Transporter;

  constructor(private readonly config: ConfigService) {}

  get configured() {
    return Boolean(this.config.get<string>('SMTP_HOST'));
  }

  async send(message: MailMessage): Promise<{ messageId: string }> {
    if (!this.configured) throw new Error('SMTP is not configured.');
    const info = await this.transport().sendMail({
      from:
        this.config.get<string>('MAIL_FROM') ||
        this.config.get<string>('SMTP_USER'),
      to: message.to,
      subject: message.subject,
      html: message.html,
      text: message.text,
      messageId: message.messageId,
      attachments: message.attachments,
    });
    return { messageId: String(info.messageId ?? message.messageId ?? '') };
  }

  private transport() {
    if (!this.transporter) {
      const port = Number(this.config.get<string>('SMTP_PORT') || 587);
      const user = this.config.get<string>('SMTP_USER');
      this.transporter = createTransport({
        host: this.config.get<string>('SMTP_HOST'),
        port,
        secure:
          // '||': .env.example ships SMTP_SECURE empty, which means "default".
          (this.config.get<string>('SMTP_SECURE') || String(port === 465)) ===
          'true',
        auth: user
          ? { user, pass: this.config.get<string>('SMTP_PASS') }
          : undefined,
        connectionTimeout: 10_000,
        greetingTimeout: 10_000,
        socketTimeout: 30_000,
      });
      this.logger.log('SMTP transport created.');
    }
    return this.transporter;
  }
}
