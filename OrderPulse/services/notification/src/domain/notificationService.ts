import { UserOTPRequestedEventSchema, UserRegisteredEventSchema } from '@stratum/contracts-ts';
import type { Logger } from '@stratum/logger';
import type { EmailSender } from '../infra/mailer.js';
import { buildOtpEmail, buildWelcomeEmail } from './templates.js';

// Go: notification/kafka_consumer.go:51-145 | Inventory: F46
export class NotificationDomainService {
  constructor(
    private readonly mailer: EmailSender,
    private readonly logger: Logger,
    private readonly frontendUrl: string,
  ) {}

  async handleMessage(topic: string, rawValue: string): Promise<void> {
    if (topic === 'user.otp_requested') {
      let parsed: unknown;
      try {
        parsed = JSON.parse(rawValue);
      } catch (err) {
        this.logger.warn({ err, topic }, 'Error unmarshaling OTP event');
        return;
      }

      const result = UserOTPRequestedEventSchema.safeParse(parsed);
      if (!result.success) {
        this.logger.warn({ err: result.error, topic }, 'Invalid OTP event payload');
        return;
      }

      const payload = result.data;
      this.logger.info(
        {
          recipient: payload.email,
          name: payload.name,
          expiresInSeconds: payload.expiresInSeconds,
          otpRedacted: true,
        },
        'Dispatching registration verification email',
      );

      const rendered = buildOtpEmail({
        name: payload.name,
        otp: payload.otp,
        expiresInSeconds: payload.expiresInSeconds,
      });

      await this.mailer.send({
        to: payload.email,
        subject: rendered.subject,
        text: rendered.text,
        html: rendered.html,
        sensitive: true,
      });
      return;
    }

    if (topic === 'user.registered') {
      let recipient = 'customer@stratum.com';
      let name = 'Valued Customer';

      try {
        const parsed = JSON.parse(rawValue) as Record<string, unknown>;
        const validated = UserRegisteredEventSchema.safeParse(parsed);
        if (validated.success) {
          if ('email' in validated.data && validated.data.email) {
            recipient = validated.data.email;
            if (validated.data.name) name = validated.data.name;
          } else if ('CustomerID' in validated.data && validated.data.CustomerID) {
            recipient = validated.data.CustomerID;
          }
        } else if (typeof parsed.customerID === 'string' && parsed.customerID) {
          recipient = parsed.customerID;
        }
      } catch (err) {
        this.logger.warn({ err, topic }, 'Error unmarshaling user.registered event');
      }

      this.logger.info({ recipient, name }, 'Sending Welcome Email');
      const rendered = buildWelcomeEmail({ name, frontendUrl: this.frontendUrl });

      await this.mailer.send({
        to: recipient,
        subject: rendered.subject,
        text: rendered.text,
        html: rendered.html,
        sensitive: false,
      });
      return;
    }

    if (topic === 'order.created') {
      this.logger.info({ topic }, 'Order Created event received');
      return;
    }

    this.logger.info({ topic }, 'Event received on notification topic');
  }
}
