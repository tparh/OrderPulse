import { createHmac } from 'node:crypto';
import type { OrderEvent } from '@stratum/contracts-ts';
import { createLogger } from '@stratum/logger';
import type { ProducerHandle } from '@stratum/messaging';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { loadPaymentsConfig } from '../src/config.js';
import { PaymentsDomainService } from '../src/domain/paymentsService.js';
import { InmemPaymentProcessor, RazorpayPaymentProcessor } from '../src/domain/processor.js';
import type { PaymentStore } from '../src/infra/db.js';
import {
  createPaymentsHttpApp,
  startPaymentsHttpServer,
  validWebhookSignature,
} from '../src/transport/http.js';

const testLogger = createLogger({ service: 'payment', level: 'silent' });

function sign(body: string, secret: string): string {
  return createHmac('sha256', secret).update(body).digest('hex');
}

function createMemoryStore(): PaymentStore & { events: Set<string> } {
  const events = new Set<string>();
  return {
    events,
    init: async () => undefined,
    hasEvent: async (id) => events.has(id),
    saveEvent: async (id) => {
      events.add(id);
    },
    close: async () => undefined,
  };
}

function createSpyProducer(): ProducerHandle & {
  published: Array<{ topic: string; key: string; value: string | object }>;
} {
  const published: Array<{ topic: string; key: string; value: string | object }> = [];
  return {
    published,
    publish: async (topic, key, value) => {
      published.push({ topic, key, value });
    },
    disconnect: async () => undefined,
  };
}

describe('payments config (Decision D1)', () => {
  it('defaults ENABLE_PAYMENT_MOCK to false', () => {
    const cfg = loadPaymentsConfig({ NODE_ENV: 'development' });
    expect(cfg.ENABLE_PAYMENT_MOCK).toBe(false);
  });

  it('refuses to start when ENABLE_PAYMENT_MOCK=true in production', () => {
    expect(() =>
      loadPaymentsConfig({ NODE_ENV: 'production', ENABLE_PAYMENT_MOCK: 'true' }),
    ).toThrow(/ENABLE_PAYMENT_MOCK/);
  });

  it('allows ENABLE_PAYMENT_MOCK=true in development', () => {
    const cfg = loadPaymentsConfig({ NODE_ENV: 'development', ENABLE_PAYMENT_MOCK: 'true' });
    expect(cfg.ENABLE_PAYMENT_MOCK).toBe(true);
  });
});

describe('payments domain and processors', () => {
  it('creates inmem payment link matching Go inmem.go', async () => {
    const processor = new InmemPaymentProcessor();
    const updateOrderAfterPaymentLink = vi.fn().mockResolvedValue(undefined);
    const service = new PaymentsDomainService(processor, { updateOrderAfterPaymentLink });

    const link = await service.createPayment({
      ID: 'ord-123',
      customerID: 'cust-456',
      Status: 'pending',
    });

    expect(link).toBe('/success.html?orderID=ord-123&customerID=cust-456');
    expect(updateOrderAfterPaymentLink).toHaveBeenCalledWith('ord-123', link);
  });

  it('creates Razorpay payment link using dynamic int64 string price and Basic auth', async () => {
    let capturedBody: Record<string, unknown> = {};
    let capturedAuth = '';
    const fetchImpl: typeof fetch = async (_url, init) => {
      capturedAuth = new Headers(init?.headers).get('authorization') ?? '';
      capturedBody = JSON.parse(String(init?.body)) as Record<string, unknown>;
      return new Response(JSON.stringify({ short_url: 'https://rzp.io/i/test123' }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    };

    const processor = new RazorpayPaymentProcessor({
      keyID: 'rzp_key',
      keySecret: 'rzp_secret',
      itemPricesJSON: JSON.stringify({ default: 9900 }),
      gatewayHTTPAddr: 'http://localhost:5173/',
      logger: testLogger,
      fetchImpl,
    });

    const order: OrderEvent = {
      ID: 'ord-1',
      customerID: 'cust-1',
      Status: 'pending',
      Items: [{ ID: '1', Name: 'Burger', Quantity: 2, Price: '19900' }],
    };

    const link = await processor.createPaymentLink(order);
    expect(link).toBe('https://rzp.io/i/test123');
    expect(capturedAuth).toBe(`Basic ${Buffer.from('rzp_key:rzp_secret').toString('base64')}`);
    expect(capturedBody).toMatchObject({
      amount: 39800,
      currency: 'INR',
      callback_url: 'http://localhost:5173/success.html?customerID=cust-1&orderID=ord-1',
      notes: { order_id: 'ord-1', customer_id: 'cust-1' },
    });
  });

  it('validates Razorpay webhook HMAC-SHA256 signatures in constant time', () => {
    const raw = Buffer.from('{"event":  "payment_link.paid"}');
    const secret = 'whsec_test';
    const sig = createHmac('sha256', secret).update(raw).digest('hex');

    expect(validWebhookSignature(raw, sig, secret)).toBe(true);
    expect(validWebhookSignature(raw, '0'.repeat(64), secret)).toBe(false);
    expect(validWebhookSignature(raw, undefined, secret)).toBe(false);
    expect(validWebhookSignature(raw, 'not-hex', secret)).toBe(false);
  });
});

describe('payments HTTP handlers (/webhook and /verify-payment)', () => {
  let closeServer: (() => Promise<void>) | undefined;

  afterEach(async () => {
    await closeServer?.();
    closeServer = undefined;
  });

  async function bootServer(overrides: {
    webhookSecret?: string;
    mockMode?: boolean;
    fetchImpl?: typeof fetch;
  }) {
    const store = createMemoryStore();
    const producer = createSpyProducer();
    const app = createPaymentsHttpApp({
      producer,
      store,
      logger: testLogger,
      webhookSecret: overrides.webhookSecret ?? 'whsec_test',
      keyID: overrides.mockMode ? '' : 'rzp_key',
      keySecret: overrides.mockMode ? '' : 'rzp_secret',
      mockMode: overrides.mockMode ?? false,
      ...(overrides.fetchImpl ? { fetchImpl: overrides.fetchImpl } : {}),
    });
    const started = await startPaymentsHttpServer(app, '127.0.0.1', 0);
    closeServer = started.close;
    const addr = started.server.address();
    const port = typeof addr === 'object' && addr ? addr.port : 0;
    return { baseUrl: `http://127.0.0.1:${port}`, store, producer };
  }

  it('verifies raw webhook body bytes, dedupes event IDs, and publishes order.paid', async () => {
    const { baseUrl, store, producer } = await bootServer({ webhookSecret: 'whsec_test' });
    const rawBody =
      '{"event":  "payment_link.paid","payload":{"payment_link":{"entity":{"notes":{"order_id":"o1","customer_id":"c1"}}}}}';
    const sig = sign(rawBody, 'whsec_test');

    // Tampered whitespace fails signature verification (Spike S4)
    const badRes = await fetch(`${baseUrl}/webhook`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'X-Razorpay-Signature': sig },
      body: JSON.stringify(JSON.parse(rawBody)),
    });
    expect(badRes.status).toBe(400);
    expect(producer.published).toHaveLength(0);

    // Valid raw bytes succeed and publish order.paid
    const okRes = await fetch(`${baseUrl}/webhook`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'X-Razorpay-Signature': sig,
        'x-razorpay-event-id': 'evt_1',
      },
      body: rawBody,
    });
    expect(okRes.status).toBe(200);
    expect(await okRes.text()).toBe('');
    expect(store.events.has('evt_1')).toBe(true);
    expect(producer.published).toEqual([
      { topic: 'order.paid', key: 'o1', value: { ID: 'o1', customerID: 'c1', Status: 'paid' } },
    ]);

    // Replay with same event ID returns 200 without re-publishing
    const dupRes = await fetch(`${baseUrl}/webhook`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'X-Razorpay-Signature': sig,
        'x-razorpay-event-id': 'evt_1',
      },
      body: rawBody,
    });
    expect(dupRes.status).toBe(200);
    expect(producer.published).toHaveLength(1);
  });

  it('handles /webhook returning 503 when webhook secret is empty', async () => {
    const { baseUrl } = await bootServer({ webhookSecret: '' });
    const res = await fetch(`${baseUrl}/webhook`, { method: 'POST', body: '{}' });
    expect(res.status).toBe(503);
  });

  it('handles /verify-payment in mock mode and live mode', async () => {
    const mock = await bootServer({ mockMode: true });
    const bad = await fetch(`${mock.baseUrl}/verify-payment`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ orderID: 'o1' }),
    });
    expect(bad.status).toBe(400);

    const ok = await fetch(`${mock.baseUrl}/verify-payment`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ orderID: 'o1', customerID: 'c1' }),
    });
    expect(ok.status).toBe(200);
    expect(await ok.json()).toEqual({ status: 'paid', verified: true });
    expect(mock.producer.published).toHaveLength(1);
    await closeServer?.();

    const live = await bootServer({
      mockMode: false,
      fetchImpl: async () =>
        new Response(
          JSON.stringify({
            payment_links: [
              { id: 'plink_1', status: 'paid', notes: { order_id: 'o2', customer_id: 'c2' } },
              { id: 'plink_2', status: 'created', notes: { order_id: 'o3', customer_id: 'c3' } },
            ],
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        ),
    });

    const paidRes = await fetch(`${live.baseUrl}/verify-payment`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ orderID: 'o2', customerID: 'c2' }),
    });
    expect(paidRes.status).toBe(200);
    expect(await paidRes.json()).toEqual({
      status: 'paid',
      verified: true,
      paymentLinkId: 'plink_1',
    });

    const unpaidRes = await fetch(`${live.baseUrl}/verify-payment`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ orderID: 'o3', customerID: 'c3' }),
    });
    expect(unpaidRes.status).toBe(200);
    expect(await unpaidRes.json()).toMatchObject({ status: 'created', verified: false });

    const missingRes = await fetch(`${live.baseUrl}/verify-payment`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ orderID: 'nope', customerID: 'c3' }),
    });
    expect(missingRes.status).toBe(404);
  });
});
