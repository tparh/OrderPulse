import type { OrderEvent } from '@stratum/contracts-ts';
import type { Logger } from '@stratum/logger';

export interface PaymentProcessor {
  createPaymentLink(order: OrderEvent): Promise<string>;
  refundPayment(order: OrderEvent): Promise<void>;
}

// Go: payments/processor/inmem/inmem.go:5-17 | Decision: D1 | Inventory: F43
export class InmemPaymentProcessor implements PaymentProcessor {
  async createPaymentLink(order: OrderEvent): Promise<string> {
    return `/success.html?orderID=${order.ID}&customerID=${order.customerID}`;
  }

  async refundPayment(_order: OrderEvent): Promise<void> {
    return undefined;
  }
}

const PAYMENT_LINKS_URL = 'https://api.razorpay.com/v1/payment_links';

function parsePaiseAmount(value: number | string | undefined): bigint | null {
  if (value === undefined) return null;
  if (typeof value === 'number') {
    if (!Number.isInteger(value)) return null;
    return BigInt(value);
  }
  if (/^\d+$/.test(value)) {
    return BigInt(value);
  }
  return null;
}

// Go: payments/processor/razorpay/razorpay.go:17-153 | Inventory: F43
export class RazorpayPaymentProcessor implements PaymentProcessor {
  private readonly keyID: string;
  private readonly keySecret: string;
  private readonly itemPrices: Record<string, bigint>;
  private readonly callbackURL: string;
  private readonly logger: Logger;
  private readonly fetchImpl: typeof fetch;

  constructor(options: {
    keyID: string;
    keySecret: string;
    itemPricesJSON: string;
    gatewayHTTPAddr: string;
    logger: Logger;
    fetchImpl?: typeof fetch;
  }) {
    if (!options.keyID || !options.keySecret) {
      throw new Error('RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET are required');
    }

    let parsed: unknown;
    try {
      parsed = JSON.parse(options.itemPricesJSON);
    } catch (err) {
      throw new Error(
        `RAZORPAY_ITEM_PRICES must be a JSON object of item IDs to paise amounts: ${err instanceof Error ? err.message : String(err)}`,
        { cause: err },
      );
    }

    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      throw new Error('RAZORPAY_ITEM_PRICES must be a JSON object of item IDs to paise amounts');
    }

    const entries = Object.entries(parsed as Record<string, unknown>);
    if (entries.length === 0) {
      throw new Error('RAZORPAY_ITEM_PRICES must define at least one item price');
    }

    const prices: Record<string, bigint> = {};
    for (const [itemID, rawPrice] of entries) {
      if (!itemID || typeof rawPrice !== 'number' || !Number.isInteger(rawPrice) || rawPrice < 100) {
        throw new Error(
          `invalid price for item "${itemID}": amount must be an integer >= 100 paise`,
        );
      }
      prices[itemID] = BigInt(rawPrice);
    }

    this.keyID = options.keyID;
    this.keySecret = options.keySecret;
    this.itemPrices = prices;
    this.callbackURL = `${options.gatewayHTTPAddr.replace(/\/+$/, '')}/success.html`;
    this.logger = options.logger;
    this.fetchImpl = options.fetchImpl ?? fetch;
  }

  private orderTotal(order: OrderEvent): { amount: bigint; description: string } {
    let amount = 0n;
    const items: string[] = [];

    for (const item of order.Items ?? []) {
      const dynamicPrice = parsePaiseAmount(item.Price);
      let price: bigint;

      if (dynamicPrice !== null && dynamicPrice >= 100n) {
        price = dynamicPrice;
      } else if (this.itemPrices[item.ID] !== undefined && this.itemPrices[item.ID]! >= 100n) {
        price = this.itemPrices[item.ID]!;
      } else if (
        item.PriceID !== undefined &&
        this.itemPrices[item.PriceID] !== undefined &&
        this.itemPrices[item.PriceID]! >= 100n
      ) {
        price = this.itemPrices[item.PriceID]!;
      } else if (this.itemPrices.default !== undefined && this.itemPrices.default >= 100n) {
        price = this.itemPrices.default;
      } else {
        price = 9900n;
        this.logger.warn(
          { itemId: item.ID, name: item.Name, fallbackPaise: 9900 },
          'item has no price in order payload or config; using fallback price',
        );
      }

      amount += price * BigInt(item.Quantity);
      items.push(`${item.Name ?? item.ID} x${item.Quantity}`);
    }

    if (amount < 100n) {
      throw new Error('order total must be at least 100 paise');
    }

    return { amount, description: `Order: ${items.join(', ')}` };
  }

  async createPaymentLink(order: OrderEvent): Promise<string> {
    const { amount, description } = this.orderTotal(order);
    const payload = {
      amount: Number(amount),
      currency: 'INR',
      reference_id: `${order.ID}_${Math.floor(Date.now() / 1000)}`,
      description,
      callback_url: `${this.callbackURL}?customerID=${order.customerID}&orderID=${order.ID}`,
      callback_method: 'get',
      notes: {
        order_id: order.ID,
        customer_id: order.customerID,
      },
    };

    const basicAuth = Buffer.from(`${this.keyID}:${this.keySecret}`).toString('base64');
    const res = await this.fetchImpl(PAYMENT_LINKS_URL, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Basic ${basicAuth}`,
      },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(15_000),
    });

    const bodyText = await res.text();
    if (!res.ok) {
      throw new Error(`Razorpay payment link API returned ${res.status}: ${bodyText.trim()}`);
    }

    let result: { short_url?: string };
    try {
      result = JSON.parse(bodyText) as { short_url?: string };
    } catch (err) {
      throw new Error(
        `parse Razorpay response: ${err instanceof Error ? err.message : String(err)}`,
        { cause: err },
      );
    }

    if (!result.short_url) {
      throw new Error('Razorpay response did not include short_url');
    }
    return result.short_url;
  }

  async refundPayment(_order: OrderEvent): Promise<void> {
    return undefined;
  }
}
