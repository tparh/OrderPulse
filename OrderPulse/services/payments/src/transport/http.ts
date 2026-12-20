import { createHmac, timingSafeEqual } from 'node:crypto';
import type { Server } from 'node:http';
import type { Logger } from '@stratum/logger';
import type { ProducerHandle } from '@stratum/messaging';
import express, { type NextFunction, type Request, type Response } from 'express';
import type { PaymentStore } from '../infra/db.js';

export interface PaymentsHttpOptions {
  producer: ProducerHandle;
  store: PaymentStore;
  logger: Logger;
  webhookSecret: string;
  keyID: string;
  keySecret: string;
  mockMode: boolean;
  fetchImpl?: typeof fetch;
}

interface RazorpayWebhookPayload {
  event?: string;
  payload?: {
    payment_link?: {
      entity?: {
        reference_id?: string;
        notes?: Record<string, string>;
      };
    };
  };
}

interface RazorpayPaymentLinksList {
  payment_links?: Array<{
    id?: string;
    status?: string;
    notes?: Record<string, string>;
  }>;
}

// Go: payments/http_handler.go:200-211 | Spike: S4 | Inventory: F28
export function validWebhookSignature(
  rawBody: Buffer,
  receivedSignature: string | undefined,
  secret: string,
): boolean {
  if (!receivedSignature || !secret) return false;
  if (!/^[0-9a-fA-F]+$/.test(receivedSignature) || receivedSignature.length % 2 !== 0) {
    return false;
  }
  const expected = createHmac('sha256', secret).update(rawBody).digest();
  const received = Buffer.from(receivedSignature, 'hex');
  if (expected.length !== received.length) return false;
  return timingSafeEqual(expected, received);
}

// Go: payments/http_handler.go:57-222 | Inventory: F28, F29
export function createPaymentsHttpApp(options: PaymentsHttpOptions): express.Express {
  const app = express();
  const fetchImpl = options.fetchImpl ?? fetch;

  const publishOrderPaid = async (orderID: string, customerID: string): Promise<void> => {
    await options.producer.publish('order.paid', orderID, {
      ID: orderID,
      customerID,
      Status: 'paid',
    });
  };

  // Mount raw body parser BEFORE express.json() so HMAC-SHA256 runs over exact wire bytes (Spike S4).
  app.post(
    '/webhook',
    express.raw({ type: '*/*', limit: '64kb' }),
    async (req: Request, res: Response): Promise<void> => {
      if (!options.webhookSecret) {
        res.status(503).end();
        return;
      }

      if (!Buffer.isBuffer(req.body)) {
        res.status(400).end();
        return;
      }

      const rawBody = req.body;
      const signature = req.header('X-Razorpay-Signature');
      if (!validWebhookSignature(rawBody, signature, options.webhookSecret)) {
        res.status(400).end();
        return;
      }

      const eventID = req.header('x-razorpay-event-id') ?? '';
      if (eventID) {
        try {
          if (await options.store.hasEvent(eventID)) {
            res.status(200).end();
            return;
          }
        } catch (err) {
          options.logger.warn({ err, eventID }, 'failed to check processed_events');
        }
      }

      let event: RazorpayWebhookPayload;
      try {
        event = JSON.parse(rawBody.toString('utf8')) as RazorpayWebhookPayload;
      } catch {
        res.status(400).end();
        return;
      }

      if (event.event !== 'payment_link.paid') {
        res.status(200).end();
        return;
      }

      const notes = event.payload?.payment_link?.entity?.notes ?? {};
      const orderID = notes.order_id ?? '';
      const customerID = notes.customer_id ?? '';
      if (!orderID || !customerID) {
        options.logger.warn('Razorpay payment link webhook missing order or customer ID');
        res.status(400).end();
        return;
      }

      try {
        await publishOrderPaid(orderID, customerID);
      } catch (err) {
        options.logger.error({ err, orderID }, 'failed to publish order.paid');
        res.status(500).end();
        return;
      }

      if (eventID) {
        try {
          await options.store.saveEvent(eventID);
        } catch (err) {
          options.logger.warn({ err, eventID }, 'failed to save processed event');
        }
      }

      options.logger.info({ orderID }, 'Razorpay payment received');
      res.status(200).end();
    },
  );

  app.post('/verify-payment', express.json(), async (req: Request, res: Response): Promise<void> => {
    const body = (req.body ?? {}) as { orderID?: unknown; customerID?: unknown };
    const orderID = typeof body.orderID === 'string' ? body.orderID : '';
    const customerID = typeof body.customerID === 'string' ? body.customerID : '';

    if (!orderID || !customerID) {
      res.status(400).json({ error: 'orderID and customerID are required' });
      return;
    }

    // D1-gated mock mode (config refuses to start if ENABLE_PAYMENT_MOCK=true in production).
    if (options.mockMode) {
      try {
        await publishOrderPaid(orderID, customerID);
        res.status(200).json({ status: 'paid', verified: true });
      } catch (err) {
        res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
      }
      return;
    }

    if (!options.keyID || !options.keySecret) {
      res.status(500).json({ error: 'Razorpay credentials are not configured' });
      return;
    }

    let resp: globalThis.Response;
    try {
      const basicAuth = Buffer.from(`${options.keyID}:${options.keySecret}`).toString('base64');
      resp = await fetchImpl('https://api.razorpay.com/v1/payment_links?count=25', {
        method: 'GET',
        headers: { authorization: `Basic ${basicAuth}` },
        signal: AbortSignal.timeout(10_000),
      });
    } catch (err) {
      res.status(500).json({
        error: `failed to contact Razorpay: ${err instanceof Error ? err.message : String(err)}`,
      });
      return;
    }

    let plinksResp: RazorpayPaymentLinksList;
    try {
      plinksResp = (await resp.json()) as RazorpayPaymentLinksList;
    } catch {
      res.status(500).json({ error: 'failed to parse Razorpay response' });
      return;
    }

    for (const plink of plinksResp.payment_links ?? []) {
      if (
        plink.notes?.order_id === orderID &&
        plink.notes?.customer_id === customerID
      ) {
        if (plink.status === 'paid') {
          try {
            await publishOrderPaid(orderID, customerID);
            res.status(200).json({
              status: 'paid',
              verified: true,
              paymentLinkId: plink.id ?? '',
            });
          } catch (err) {
            res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
          }
          return;
        }
        res.status(200).json({
          status: plink.status ?? '',
          verified: false,
          message: 'Payment has not been completed on Razorpay yet.',
        });
        return;
      }
    }

    res.status(404).json({ error: 'No matching payment link found in Razorpay for this order' });
  });

  // Translate Express body-parser errors (e.g. malformed JSON, >64kb webhook body) to 400 matching Go.
  app.use((err: Error & { status?: number }, _req: Request, res: Response, _next: NextFunction) => {
    const status = err.status === 413 || err instanceof SyntaxError ? 400 : 500;
    res.status(status).end();
  });

  return app;
}

export async function startPaymentsHttpServer(
  app: express.Express,
  host: string,
  port: number,
): Promise<{ server: Server; close: () => Promise<void> }> {
  return new Promise((resolve, reject) => {
    const server = app.listen(port, host, () => {
      resolve({
        server,
        close: () =>
          new Promise<void>((resClose, rejClose) => {
            server.close((err) => (err ? rejClose(err) : resClose()));
          }),
      });
    });
    server.once('error', reject);
  });
}
