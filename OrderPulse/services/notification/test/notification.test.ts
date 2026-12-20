import type { Logger } from '@stratum/logger';
import type { ConsumerOptions } from '@stratum/messaging';
import type { Transporter } from 'nodemailer';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const captured = {
  options: undefined as ConsumerOptions | undefined,
};

vi.mock('@stratum/messaging', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@stratum/messaging')>();
  return {
    ...actual,
    createConsumer: vi.fn(async (opts: ConsumerOptions) => {
      captured.options = opts;
      return { disconnect: async () => undefined };
    }),
  };
});

import { loadNotificationConfig, parseHostPort } from '../src/config.js';
import { NotificationDomainService } from '../src/domain/notificationService.js';
import { buildOtpEmail, buildWelcomeEmail } from '../src/domain/templates.js';
import { SmtpEmailSender, type EmailMessage } from '../src/infra/mailer.js';
import { startNotificationKafkaConsumer } from '../src/transport/kafka.js';

function createSpyLogger(): {
  logger: Logger;
  entries: Array<{ level: string; args: unknown[] }>;
} {
  const entries: Array<{ level: string; args: unknown[] }> = [];
  const logger = {
    info: (...args: unknown[]) => entries.push({ level: 'info', args }),
    warn: (...args: unknown[]) => entries.push({ level: 'warn', args }),
    error: (...args: unknown[]) => entries.push({ level: 'error', args }),
    debug: (...args: unknown[]) => entries.push({ level: 'debug', args }),
    fatal: (...args: unknown[]) => entries.push({ level: 'fatal', args }),
    trace: (...args: unknown[]) => entries.push({ level: 'trace', args }),
    child: () => logger,
  } as unknown as Logger;
  return { logger, entries };
}

describe('notification config and templates', () => {
  it('uses Go-matching defaults', () => {
    const cfg = loadNotificationConfig({});
    expect(cfg.ADVERTISED_ADDR).toBe('localhost:2006');
    expect(cfg.SMTP_HOST).toBe('smtp.gmail.com');
    expect(cfg.SMTP_PORT).toBe(587);
    expect(cfg.SMTP_SENDER_NAME).toBe('OrderPulse');
    expect(parseHostPort('notification:2006')).toEqual({ host: 'notification', port: 2006 });
  });

  it('renders OTP and welcome templates matching Go subjects and escaping HTML', () => {
    const otp = buildOtpEmail({ name: '<Alice>', otp: '482910', expiresInSeconds: 300 });
    expect(otp.subject).toBe('Your OrderPulse Verification Code');
    expect(otp.text).toContain('482910');
    expect(otp.html).toContain('&lt;Alice&gt;');
    expect(otp.html).not.toContain('<Alice>');

    const welcome = buildWelcomeEmail({ name: 'Bob', frontendUrl: 'http://localhost:5173/' });
    expect(welcome.subject).toBe('Welcome to OrderPulse!');
    expect(welcome.text).toContain('http://localhost:5173');
    expect(welcome.html).toContain('http://localhost:5173/products');
  });
});

describe('SmtpEmailSender', () => {
  it('redacts sensitive OTP bodies in dev fallback mode logs', async () => {
    const { logger, entries } = createSpyLogger();
    const sender = new SmtpEmailSender(
      { host: 'smtp.gmail.com', port: 587, email: '', password: '', senderName: 'OrderPulse' },
      logger,
    );

    expect(sender.isSmtpEnabled()).toBe(false);
    await sender.send({
      to: 'alice@example.com',
      subject: 'Your OrderPulse Verification Code',
      text: 'Secret OTP is 987654',
      html: '<p>987654</p>',
      sensitive: true,
    });

    const serialized = JSON.stringify(entries);
    expect(serialized).not.toContain('987654');
    expect(serialized).toContain('[REDACTED]');
  });

  it('sends mail via transporter and swallows SMTP failures like Go', async () => {
    const { logger, entries } = createSpyLogger();
    const sendMail = vi.fn().mockRejectedValueOnce(new Error('smtp refused')).mockResolvedValue({});
    const sender = new SmtpEmailSender(
      {
        host: 'smtp.gmail.com',
        port: 587,
        email: 'noreply@stratum.test',
        password: 'app-password',
        senderName: 'OrderPulse',
      },
      logger,
      { sendMail, close: vi.fn() } as unknown as Transporter,
    );

    expect(sender.isSmtpEnabled()).toBe(true);
    await expect(
      sender.send({ to: 'bob@example.com', subject: 'Hi', text: 'Hello', html: '<p>Hello</p>' }),
    ).resolves.toBeUndefined();
    expect(entries.some((e) => e.level === 'error')).toBe(true);

    await sender.send({ to: 'bob@example.com', subject: 'Hi', text: 'Hello', html: '<p>Hello</p>' });
    expect(sendMail).toHaveBeenCalledTimes(2);
    expect(sendMail).toHaveBeenLastCalledWith(
      expect.objectContaining({
        from: '"OrderPulse" <noreply@stratum.test>',
        to: 'bob@example.com',
        subject: 'Hi',
      }),
    );
  });
});

describe('NotificationDomainService and Kafka consumer', () => {
  beforeEach(() => {
    captured.options = undefined;
  });

  it('handles OTP, registered variants, invalid payloads, and order.created without leaking OTP', async () => {
    const sent: EmailMessage[] = [];
    const { logger, entries } = createSpyLogger();
    const service = new NotificationDomainService(
      { send: async (msg) => { sent.push(msg); }, close: () => undefined },
      logger,
      'http://localhost:5173',
    );

    await service.handleMessage(
      'user.otp_requested',
      JSON.stringify({
        email: 'alice@example.com',
        name: 'Alice',
        otp: '112233',
        expiresInSeconds: 300,
        requestedAt: '2026-12-19T12:00:00Z',
      }),
    );
    expect(sent).toHaveLength(1);
    expect(sent[0]?.sensitive).toBe(true);
    expect(sent[0]?.text).toContain('112233');
    expect(JSON.stringify(entries)).not.toContain('112233');

    await service.handleMessage('user.otp_requested', '{invalid');
    await service.handleMessage('user.otp_requested', JSON.stringify({ email: 'bad' }));
    expect(sent).toHaveLength(1);

    await service.handleMessage(
      'user.registered',
      JSON.stringify({
        email: 'bob@example.com',
        name: 'Bob',
        customerID: 'bob@example.com',
        role: 'customer',
        registeredAt: '2026-12-19T12:00:00Z',
      }),
    );
    await service.handleMessage(
      'user.registered',
      JSON.stringify({ AccessToken: 'a', RefreshToken: 'r', CustomerID: 'carol@example.com' }),
    );
    await service.handleMessage(
      'user.registered',
      JSON.stringify({ customerID: 'dave@example.com' }),
    );
    await service.handleMessage('order.created', JSON.stringify({ ID: '1', customerID: 'x', Status: 'pending' }));

    expect(sent).toHaveLength(4);
    expect(sent[1]?.to).toBe('bob@example.com');
    expect(sent[2]?.to).toBe('carol@example.com');
    expect(sent[3]?.to).toBe('dave@example.com');
  });

  it('subscribes to notification-service-group and exact Go topics', async () => {
    const { logger } = createSpyLogger();
    const service = new NotificationDomainService(
      { send: async () => undefined, close: () => undefined },
      logger,
      'http://localhost:5173',
    );

    await startNotificationKafkaConsumer({
      brokers: ['localhost:9092'],
      service,
      logger,
    });

    expect(captured.options?.groupId).toBe('notification-service-group');
    expect(captured.options?.topics).toEqual([
      'order.created',
      'user.registered',
      'user.otp_requested',
    ]);
  });
});
