import type { ProtoCart, ProtoItem, ProtoOrder } from '@stratum/contracts-ts';

/**
 * Case-insensitive JSON object field lookup (matches Go encoding/json behavior).
 */
export function getJsonField(obj: Record<string, unknown>, key: string): unknown {
  if (key in obj) return obj[key];
  const lower = key.toLowerCase();
  for (const [k, v] of Object.entries(obj)) {
    if (k.toLowerCase() === lower) return v;
  }
  return undefined;
}

export function getStringField(obj: Record<string, unknown>, key: string): string {
  const val = getJsonField(obj, key);
  return typeof val === 'string' ? val : '';
}

export function getIntField(obj: Record<string, unknown>, key: string): number {
  const val = getJsonField(obj, key);
  if (typeof val === 'number' && Number.isFinite(val)) return Math.trunc(val);
  if (typeof val === 'string' && /^-?\d+$/.test(val)) return Number.parseInt(val, 10);
  return 0;
}

/**
 * Serializes a proto Item matching Go encoding/json (Price as JSON number, omitempty semantics).
 */
export function serializeItemHttp(item: ProtoItem): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  if (item.ID) out.ID = item.ID;
  if (item.Name) out.Name = item.Name;
  if (item.Quantity) out.Quantity = item.Quantity;
  if (item.PriceID) out.PriceID = item.PriceID;
  const priceNum = Number(item.Price);
  if (Number.isFinite(priceNum) && priceNum !== 0) out.Price = priceNum;
  return out;
}

/**
 * Serializes a proto Order matching Go encoding/json (verified against tools/golden-master/recordings/golden.json).
 */
export function serializeOrderHttp(order: ProtoOrder): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  if (order.ID) out.ID = order.ID;
  if (order.customerID) out.customerID = order.customerID;
  if (order.Status) out.Status = order.Status;
  if (order.Items && order.Items.length > 0) {
    out.Items = order.Items.map(serializeItemHttp);
  }
  if (order.PaymentLink) out.PaymentLink = order.PaymentLink;
  return out;
}

/**
 * Serializes a proto Cart matching Go encoding/json (Items omitted when empty).
 */
export function serializeCartHttp(cart: ProtoCart): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  if (cart.CustomerID) out.CustomerID = cart.CustomerID;
  if (cart.Items && cart.Items.length > 0) {
    out.Items = cart.Items.map((i) => ({
      ProductID: i.ProductID,
      Quantity: i.Quantity,
    }));
  }
  return out;
}
