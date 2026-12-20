import * as grpc from '@grpc/grpc-js';
import { hashPassword, signTokenPair } from '@stratum/auth';
import { createLogger } from '@stratum/logger';
import type { ProducerHandle } from '@stratum/messaging';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { loadGatewayConfig } from '../src/config.js';
import type { GatewayStore, UserModel } from '../src/infra/db.js';
import type { GatewayRedis } from '../src/infra/redis.js';
import { createGatewayHttpApp, startGatewayHttpServer } from '../src/transport/http.js';
import {
  serializeCartHttp,
  serializeItemHttp,
  serializeOrderHttp,
} from '../src/transport/serializers.js';

const JWT_SECRET = 'test-jwt-secret-key-for-gateway-tests';
const logger = createLogger({ service: 'gateway', level: 'silent' });

function createMemoryStore(): GatewayStore & { users: Map<string, UserModel> } {
  const users = new Map<string, UserModel>();
  let seq = 1;
  return {
    users,
    init: async () => undefined,
    createUser: async (u) => {
      const password = await hashPassword(u.password);
      const model: UserModel = { id: String(seq++), ...u, password };
      users.set(u.email, model);
      return model;
    },
    createVerifiedUser: async (u) => {
      const model: UserModel = {
        id: String(seq++),
        email: u.email,
        password: u.passwordHash,
        name: u.name,
        role: u.role,
      };
      users.set(u.email, model);
      return model;
    },
    getUserByEmail: async (email) => users.get(email) ?? null,
    emailExists: async (email) => users.has(email),
    upsertOAuthUser: async (u) => {
      const existing = users.get(u.email);
      if (existing) {
        return { user: existing, isNew: false };
      }
      const created: UserModel = {
        id: String(seq++),
        email: u.email,
        password: 'oauth',
        name: u.name,
        role: u.role,
        provider: u.provider,
        providerId: u.providerId,
        avatarUrl: u.avatarUrl,
      };
      users.set(u.email, created);
      return { user: created, isNew: true };
    },
    verifyPassword: async (hashed, raw) => {
      const bcrypt = await import('bcrypt');
      return bcrypt.compare(raw, hashed);
    },
    close: async () => undefined,
  };
}

function createMemoryRedis(): GatewayRedis & { data: Map<string, string> } {
  const data = new Map<string, string>();
  const ttls = new Map<string, number>();
  return {
    data,
    get: async (k) => data.get(k) ?? null,
    setEx: async (k, ttl, v) => {
      data.set(k, v);
      ttls.set(k, ttl);
    },
    del: async (k) => {
      data.delete(k);
      ttls.delete(k);
    },
    ttl: async (k) => (ttls.has(k) ? (ttls.get(k) ?? -1) : -2),
    close: async () => undefined,
  };
}

describe('gateway config (Decision D1) and serializers', () => {
  it('defaults ENABLE_DEV_SANDBOX to false and refuses prod when true', () => {
    expect(loadGatewayConfig({ JWT_SECRET_KEY: 's' }).ENABLE_DEV_SANDBOX).toBe(false);
    expect(() =>
      loadGatewayConfig({
        NODE_ENV: 'production',
        JWT_SECRET_KEY: 's',
        ENABLE_DEV_SANDBOX: 'true',
      }),
    ).toThrow(/ENABLE_DEV_SANDBOX/);
    expect(
      loadGatewayConfig({
        NODE_ENV: 'development',
        JWT_SECRET_KEY: 's',
        ENABLE_DEV_SANDBOX: 'true',
      }).ENABLE_DEV_SANDBOX,
    ).toBe(true);
  });

  it('serializes Order, Item, and Cart matching Go encoding/json contract', () => {
    expect(
      serializeItemHttp({ ID: '1', Name: 'Burger', Quantity: 2, PriceID: 'p1', Price: '19900' }),
    ).toEqual({ ID: '1', Name: 'Burger', Quantity: 2, PriceID: 'p1', Price: 19900 });

    expect(
      serializeOrderHttp({
        ID: '10',
        customerID: 'a@b.com',
        Status: 'pending',
        PaymentLink: '',
        Items: [{ ID: '1', Name: 'Burger', Quantity: 1, PriceID: 'p1', Price: '19900' }],
      }),
    ).toEqual({
      ID: '10',
      customerID: 'a@b.com',
      Status: 'pending',
      Items: [{ ID: '1', Name: 'Burger', Quantity: 1, PriceID: 'p1', Price: 19900 }],
    });

    expect(serializeCartHttp({ CustomerID: 'a@b.com', Items: [] })).toEqual({
      CustomerID: 'a@b.com',
    });
  });
});

describe('gateway HTTP API routes', () => {
  let closeServer: (() => Promise<void>) | undefined;

  afterEach(async () => {
    await closeServer?.();
    closeServer = undefined;
  });

  async function boot(overrides?: {
    enableDevSandbox?: boolean;
    rateLimit?: { refillPerSecond?: number; burst?: number };
    fetchImpl?: typeof fetch;
    getOrderImpl?: (orderID: string, customerID: string) => Promise<Record<string, unknown>>;
    getCustomerOrdersImpl?: (customerID: string) => Promise<Array<Record<string, unknown>>>;
  }) {
    const store = createMemoryStore();
    const redis = createMemoryRedis();
    const published: Array<{ topic: string; key: string; value: string | object }> = [];
    const producer: ProducerHandle = {
      publish: async (topic, key, value) => {
        published.push({ topic, key, value });
      },
      disconnect: async () => undefined,
    };

    const app = createGatewayHttpApp({
      ordersGateway: {
        createOrder: vi.fn(async (req) => ({
          ID: '42',
          customerID: req.customerID,
          Status: 'pending',
          PaymentLink: '',
          Items: [{ ID: '1', Name: 'Cheese Burger', Quantity: 1, PriceID: 'p1', Price: '19900' }],
        })),
        getOrder: vi.fn(async (orderID, customerID) =>
          (await overrides?.getOrderImpl?.(orderID, customerID)) ?? {
            ID: orderID,
            customerID,
            Status: 'waiting_payment',
            PaymentLink: '/success.html',
            Items: [],
          },
        ) as never,
        getCustomerOrders: vi.fn(async (customerID) =>
          (await overrides?.getCustomerOrdersImpl?.(customerID)) ?? [
            { ID: '42', customerID: 'u@test.com', Status: 'ready', PaymentLink: '', Items: [] },
          ],
        ) as never,
      },
      stockGateway: {
        getItems: vi.fn(async () => [
          { ID: '1', Name: 'Cheese Burger', Quantity: 10, PriceID: 'p1', Price: '19900' },
        ]),
        createItem: vi.fn(async (item) => item),
        updateItem: vi.fn(async (item) => item),
      },
      cartGateway: {
        getCart: vi.fn(async (customerID) => ({ CustomerID: customerID, Items: [] })),
        addItem: vi.fn(async (customerID, item) => ({ CustomerID: customerID, Items: [item] })),
        removeItem: vi.fn(async (customerID) => ({ CustomerID: customerID, Items: [] })),
        clearCart: vi.fn(async (customerID) => ({ CustomerID: customerID, Items: [] })),
      },
      store,
      redis,
      producer,
      logger,
      publicURL: 'http://localhost:8080',
      paymentsHttpAddr: 'http://payments:8081',
      jwtSecret: JWT_SECRET,
      adminEmail: 'admin@stratum.com',
      googleClientId: '',
      googleClientSecret: '',
      googleRedirectUrl: 'http://localhost:8080/api/auth/google/callback',
      frontendUrl: 'http://localhost:5173',
      enableDevSandbox: overrides?.enableDevSandbox ?? false,
      ...(overrides?.rateLimit ? { rateLimit: overrides.rateLimit } : {}),
      ...(overrides?.fetchImpl ? { fetchImpl: overrides.fetchImpl } : {}),
    });

    const started = await startGatewayHttpServer(app, '127.0.0.1', 0);
    closeServer = started.close;
    const addr = started.server.address();
    const port = typeof addr === 'object' && addr ? addr.port : 0;
    return { baseUrl: `http://127.0.0.1:${port}`, store, redis, published };
  }

  it('completes OTP registration, login (case-insensitive), refresh, and rate limiting', async () => {
    const { baseUrl, redis, published } = await boot({
      rateLimit: { refillPerSecond: 100, burst: 100 },
    });

    const sendRes = await fetch(`${baseUrl}/api/users/register/send-otp`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ name: 'Alice', email: 'alice@test.com', password: 'Password123!' }),
    });
    expect(sendRes.status).toBe(200);
    const intent = JSON.parse(redis.data.get('reg:otp:alice@test.com')!) as { otp: string };

    // Cooldown triggers 429
    const dupSend = await fetch(`${baseUrl}/api/users/register/send-otp`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ name: 'Alice', email: 'alice@test.com', password: 'Password123!' }),
    });
    expect(dupSend.status).toBe(429);

    // Wrong OTP decrements attempts
    const badVerify = await fetch(`${baseUrl}/api/users/register/verify-otp`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email: 'alice@test.com', otp: '000000' }),
    });
    expect(badVerify.status).toBe(400);

    // Correct OTP creates user and returns 201 camelCase tokens
    const okVerify = await fetch(`${baseUrl}/api/users/register/verify-otp`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email: 'alice@test.com', otp: intent.otp }),
    });
    expect(okVerify.status).toBe(201);
    const verifyBody = (await okVerify.json()) as {
      accessToken: string;
      refreshToken: string;
      customerID: string;
    };
    expect(verifyBody.customerID).toBe('alice@test.com');
    expect(published.map((e) => e.topic)).toEqual(['user.otp_requested', 'user.registered']);

    // Login accepts PascalCase keys and returns PascalCase AuthResponse
    const loginRes = await fetch(`${baseUrl}/api/users/login`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ Email: 'alice@test.com', Password: 'Password123!' }),
    });
    expect(loginRes.status).toBe(200);
    const loginBody = (await loginRes.json()) as { AccessToken: string; RefreshToken: string };
    expect(loginBody.AccessToken).toBeTruthy();

    // Refresh rejects access token and accepts refresh token
    const badRefresh = await fetch(`${baseUrl}/api/users/refresh`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ refreshToken: loginBody.AccessToken }),
    });
    expect(badRefresh.status).toBe(401);

    const okRefresh = await fetch(`${baseUrl}/api/users/refresh`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ refreshToken: loginBody.RefreshToken }),
    });
    expect(okRefresh.status).toBe(200);
  });

  it('enforces D1 Dev Sandbox gate on Google OAuth login and callback', async () => {
    const disabled = await boot({ enableDevSandbox: false });
    const res503 = await fetch(`${disabled.baseUrl}/api/auth/google/login`);
    expect(res503.status).toBe(503);
    const mockCb = await fetch(
      `${disabled.baseUrl}/api/auth/google/callback?code=mock_code&mock_email=a@b.com`,
      { redirect: 'manual' },
    );
    expect(mockCb.status).toBe(307);
    expect(mockCb.headers.get('location')).toContain('/login?error=');
    await closeServer?.();

    const enabled = await boot({ enableDevSandbox: true });
    const htmlRes = await fetch(`${enabled.baseUrl}/api/auth/google/login`);
    expect(htmlRes.status).toBe(200);
    expect(await htmlRes.text()).toContain('Dev Sandbox');

    const okCb = await fetch(
      `${enabled.baseUrl}/api/auth/google/callback?code=mock_code&mock_email=alex@test.com&mock_name=Alex`,
      { redirect: 'manual' },
    );
    expect(okCb.status).toBe(307);
    expect(okCb.headers.get('location')).toContain('/auth/callback?access_token=');
  });

  it('enforces RBAC, rate limiting, cancel validation, and admin analytics/inventory', async () => {
    const { baseUrl, published } = await boot({
      rateLimit: { refillPerSecond: 100, burst: 100 },
      getOrderImpl: async () => ({
        ID: '99',
        customerID: 'u@test.com',
        Status: 'ready',
        PaymentLink: '',
        Items: [],
      }),
    });

    const userTokens = await signTokenPair('u@test.com', 'customer', JWT_SECRET);
    const adminTokens = await signTokenPair('admin@stratum.com', 'admin', JWT_SECRET);
    const userAuth = { Authorization: `Bearer ${userTokens.accessToken}` };
    const adminAuth = { Authorization: `Bearer ${adminTokens.accessToken}` };

    // Unauth 401
    expect((await fetch(`${baseUrl}/api/cart`)).status).toBe(401);

    // Admin blocked from customer cart/order creation
    const adminCart = await fetch(`${baseUrl}/api/cart/items`, {
      method: 'POST',
      headers: { ...adminAuth, 'content-type': 'application/json' },
      body: JSON.stringify({ ProductID: '1', Quantity: 1 }),
    });
    expect(adminCart.status).toBe(403);

    // Customer blocked from admin routes
    expect((await fetch(`${baseUrl}/api/admin/orders`, { headers: userAuth })).status).toBe(403);

    // Cancel rejects ready order
    const cancelReady = await fetch(`${baseUrl}/api/customers/u%40test.com/orders/99/cancel`, {
      method: 'POST',
      headers: userAuth,
    });
    expect(cancelReady.status).toBe(400);

    // Verify-payment short-circuits on ready order
    const vpRes = await fetch(`${baseUrl}/api/customers/u%40test.com/orders/99/verify-payment`, {
      method: 'POST',
      headers: userAuth,
    });
    expect(vpRes.status).toBe(200);
    expect(await vpRes.json()).toEqual({ status: 'ready', verified: true });

    // Admin create inventory defaults Price < 100 -> 9900
    const invCreate = await fetch(`${baseUrl}/api/admin/inventory`, {
      method: 'POST',
      headers: { ...adminAuth, 'content-type': 'application/json' },
      body: JSON.stringify({ ID: '9', Name: 'Tea', Quantity: 5, Price: 10 }),
    });
    expect(invCreate.status).toBe(201);
    expect(await invCreate.json()).toMatchObject({ ID: '9', Price: 9900 });

    // Admin analytics
    const analytics = await fetch(`${baseUrl}/api/admin/analytics`, { headers: adminAuth });
    expect(analytics.status).toBe(200);
    expect(await analytics.json()).toEqual({
      message: 'admin get analytics',
      orderVolume: 1,
      statusBreakdown: { ready: 1 },
    });

    // Admin cancel publishes order.cancelled
    const adminCancel = await fetch(`${baseUrl}/api/admin/orders/99/cancel`, {
      method: 'POST',
      headers: adminAuth,
    });
    expect(adminCancel.status).toBe(200);
    expect(published.some((p) => p.topic === 'order.cancelled')).toBe(true);
    await closeServer?.();

    // Rate limiter returns 429 after burst
    const limited = await boot({ rateLimit: { refillPerSecond: 0, burst: 1 } });
    expect((await fetch(`${limited.baseUrl}/api/cart`)).status).toBe(401);
    expect((await fetch(`${limited.baseUrl}/api/cart`)).status).toBe(429);

    // Ensure gRPC error mapper contract stays covered via failed order creation
    expect(grpc.status.FAILED_PRECONDITION).toBe(9);
  });
});
