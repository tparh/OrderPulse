import type { Logger } from '@stratum/logger';
import nodemailer, { type Transporter } from 'nodemailer';

export interface EmailMessage {
  to: string;
  subject: string;
  text: string;
  html: string;
  sensitive?: boolean;
}

export interface EmailSender {
  send(msg: EmailMessage): Promise<void>;
  close(): void;
}

export interface SmtpConfig {
  host: string;
  port: number;
  email: string;
  password: string;
  senderName: string;
}

// Go: notification/kafka_consumer.go:148-176 | Inventory: F46
export class SmtpEmailSender implements EmailSender {
  private readonly transporter: Transporter | null;
  private readonly fromHeader: string;

  constructor(
    private readonly smtpCfg: SmtpConfig,
    private readonly logger: Logger,
    transporterOverride?: Transporter,
  ) {
    this.fromHeader = `"${smtpCfg.senderName}" <${smtpCfg.email}>`;
    if (transporterOverride) {
      this.transporter = transporterOverride;
    } else if (smtpCfg.email && smtpCfg.password) {
      this.transporter = nodemailer.createTransport({
        host: smtpCfg.host,
        port: smtpCfg.port,
        secure: smtpCfg.port === 465,
        auth: {
          user: smtpCfg.email,
          pass: smtpCfg.password,
        },
      });
    } else {
      this.transporter = null;
    }
  }

  isSmtpEnabled(): boolean {
    return this.transporter !== null;
  }

  async send(msg: EmailMessage): Promise<void> {
    if (!this.transporter) {
      // Dev fallback mode matching Go notification/kafka_consumer.go:149-154,
      // redacting sensitive bodies (e.g. OTP codes) per AGENTS.md security rules.
      this.logger.info(
        {
          to: msg.to,
          subject: msg.subject,
          mode: 'dev-stub',
          ...(msg.sensitive ? { body: '[REDACTED]' } : { message: msg.text }),
        },
        'DEV STUB (No SMTP credentials) email dispatched',
      );
      return;
    }

    try {
      await this.transporter.sendMail({
        from: this.fromHeader,
        to: msg.to,
        subject: msg.subject,
        text: msg.text,
        html: msg.html,
      });
      this.logger.info(
        { to: msg.to, subject: msg.subject, host: this.smtpCfg.host },
        'Successfully sent email via SMTP',
      );
    } catch (err) {
      this.logger.error(
        { err, to: msg.to, subject: msg.subject },
        'Failed to dispatch SMTP email',
      );
    }
  }

  close(): void {
    this.transporter?.close();
  }
}
