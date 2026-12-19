import { randomBytes, randomInt } from 'node:crypto';
import type { Server } from 'node:http';
import { hashPassword, signTokenPair, verifyToken } from '@stratum/auth';
import type { ProtoItem, ProtoItemsWithQuantity } from '@stratum/contracts-ts';
import type { Logger } from '@stratum/logger';
import type { ProducerHandle } from '@stratum/messaging';
import { getTracer } from '@stratum/telemetry';
import express, { type NextFunction, type Request, type Response } from 'express';
import type { GatewayStore } from '../infra/db.js';
import type { GatewayRedis } from '../infra/redis.js';
import type { CartGateway, OrdersGateway, StockGateway } from './grpcClients.js';
import {
  adminAuthMiddleware,
  createAuthMiddleware,
  createGlobalRateLimiter,
  getAuthLocals,
  writeGrpcError,
} from './middleware.js';
import {
  getIntField,
  getStringField,
  serializeCartHttp,
  serializeItemHttp,
  serializeOrderHttp,
} from './serializers.js';

export interface GatewayHttpOptions {
  ordersGateway: OrdersGateway;
  stockGateway: StockGateway;
  cartGateway: CartGateway;
  store: GatewayStore;
  redis: GatewayRedis;
  producer: ProducerHandle;
  logger: Logger;
  publicURL: string;
  paymentsHttpAddr: string;
  jwtSecret: string;
  adminEmail: string;
  googleClientId: string;
  googleClientSecret: string;
  googleRedirectUrl: string;
  frontendUrl: string;
  enableDevSandbox: boolean;
  rateLimit?: { refillPerSecond?: number; burst?: number };
  fetchImpl?: typeof fetch;
}

interface RegistrationIntent {
  name: string;
  email: string;
  passwordHash: string;
  role: string;
  otp: string;
  attempts: number;
  createdAt: string;
}

function generateSecureOtp(): string {
  return String(randomInt(100000, 1000000));
}

function resolveRole(email: string, adminEmail: string): string {
  if (email === adminEmail || email === 'admin@stratum.com' || email === 'admin@oms.com') {
    return 'admin';
  }
  return 'customer';
}

function escapeHtmlAttr(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

// Go: gateway/http_handler.go:603-679 | Decision: D1 | Inventory: F10
function renderDevGoogleConsentHtml(adminEmail: string, redirectPath: string): string {
  const safeRedirectAttr = escapeHtmlAttr(redirectPath);
  const safeAdminDisplay = escapeHtmlAttr(adminEmail);
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <title>Google Sign-In (Development Mode) - OrderPulse</title>
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
</head>
<body>
  <div class="card">
    <span class="badge">Dev Sandbox</span>
    <h1>Sign in with Google</h1>
    <p class="sub">Choose a demo account or enter any Google identity to simulate OAuth verification instantly.</p>
    <a href="/api/auth/google/callback?code=mock_code&mock_name=Alex%20Mercer&mock_email=alex.google@stratum.com&redirect=${encodeURIComponent(redirectPath)}" class="preset-btn">Alex Mercer (Customer)</a>
    <a href="/api/auth/google/callback?code=mock_code&mock_name=Operations%20Lead&mock_email=${encodeURIComponent(adminEmail)}&redirect=${encodeURIComponent(redirectPath)}" class="preset-btn">Operations Lead (${safeAdminDisplay})</a>
    <form action="/api/auth/google/callback" method="GET">
      <input type="hidden" name="code" value="mock_code" />
      <input type="hidden" name="redirect" value="${safeRedirectAttr}" />
      <input type="text" name="mock_name" placeholder="Full Name (e.g. Sarah Connor)" required />
      <input type="email" name="mock_email" placeholder="Google Email (e.g. sarah@gmail.com)" required />
      <button type="submit" class="submit-btn">Authorize &amp; Continue</button>
    </form>
  </div>
</body>
</html>`;
}

// Go: gateway/http_handler.go:105-1304 | Inventory: F01-F27
export function createGatewayHttpApp(options: GatewayHttpOptions): express.Express {
  const app = express();
  const fetchImpl = options.fetchImpl ?? fetch;

  app.use((req: Request, res: Response, next: NextFunction): void => {
    const tracer = getTracer('gateway');
    tracer.startActiveSpan(`${req.method} ${req.path}`, (span) => {
      span.setAttribute('http.method', req.method);
      span.setAttribute('http.target', req.originalUrl);
      let ended = false;
      const finish = (): void => {
        if (ended) return;
        ended = true;
        span.setAttribute('http.status_code', res.statusCode);
        span.end();
      };
      res.once('finish', finish);
      res.once('close', finish);
      next();
    });
  });
  app.use(createGlobalRateLimiter(options.rateLimit));
  app.use(express.json());

  const asRecord = (body: unknown): Record<string, unknown> =>
    body && typeof body === 'object' && !Array.isArray(body)
      ? (body as Record<string, unknown>)
      : {};

  // ---- PUBLIC AUTH ROUTES (F04-F11) ----

  // Go: gateway/http_handler.go:145-187 | Inventory: F04
  app.post('/api/users/register', async (req: Request, res: Response): Promise<void> => {
    const body = asRecord(req.body);
    const email = getStringField(body, 'email');
    const password = getStringField(body, 'password');
    const name = getStringField(body, 'name');
    const role = resolveRole(email, options.adminEmail);

    try {
      const user = await options.store.createUser({ email, password, name, role });
      const tokens = await signTokenPair(user.email, user.role, options.jwtSecret);
      const authRes = {
        AccessToken: tokens.accessToken,
        RefreshToken: tokens.refreshToken,
        CustomerID: user.email,
      };
      await options.producer.publish('user.registered', user.email, authRes).catch((err: unknown) => {
        options.logger.warn({ err, email: user.email }, 'failed to publish user.registered');
      });
      res.status(200).json(authRes);
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  // Go: gateway/http_handler.go:213-313 | Inventory: F05
  app.post('/api/users/register/send-otp', async (req: Request, res: Response): Promise<void> => {
    const body = asRecord(req.body);
    const email = getStringField(body, 'email').trim().toLowerCase();
    const name = getStringField(body, 'name').trim();
    const password = getStringField(body, 'password');

    if (!email || !email.includes('@')) {
      res.status(400).json({ error: 'A valid email address is required' });
      return;
    }
    if (name.length < 2) {
      res.status(400).json({ error: 'Name must be at least 2 characters' });
      return;
    }
    if (password.length < 6) {
      res.status(400).json({ error: 'Password must be at least 6 characters' });
      return;
    }

    try {
      if (await options.store.emailExists(email)) {
        res.status(409).json({
          error: 'An account with this email address already exists. Please sign in.',
        });
        return;
      }

      const cooldownKey = `reg:cooldown:${email}`;
      const ttl = await options.redis.ttl(cooldownKey);
      if (ttl > 0) {
        res.status(429).json({
          error: `Please wait ${ttl} seconds before requesting another code.`,
        });
        return;
      }

      const otp = generateSecureOtp();
      const passwordHash = await hashPassword(password);
      const role = resolveRole(email, options.adminEmail);
      const intent: RegistrationIntent = {
        name,
        email,
        passwordHash,
        role,
        otp,
        attempts: 0,
        createdAt: new Date().toISOString(),
      };

      await options.redis.setEx(`reg:otp:${email}`, 300, JSON.stringify(intent));
      await options.redis.setEx(cooldownKey, 60, '1');

      await options.producer
        .publish('user.otp_requested', email, {
          email,
          name,
          otp,
          expiresInSeconds: 300,
          requestedAt: new Date().toISOString(),
        })
        .catch((err: unknown) => {
          options.logger.warn({ err, email }, 'failed to publish user.otp_requested');
        });

      res.status(200).json({
        message: 'Verification code sent to your email',
        email,
        expiresInSeconds: 300,
        cooldownSeconds: 60,
      });
    } catch (err) {
      options.logger.error({ err, email }, 'send-otp failed');
      res.status(500).json({ error: 'Failed to initiate verification session' });
    }
  });

  // Go: gateway/http_handler.go:320-417 | Inventory: F06
  app.post('/api/users/register/verify-otp', async (req: Request, res: Response): Promise<void> => {
    const body = asRecord(req.body);
    const email = getStringField(body, 'email').trim().toLowerCase();
    const otp = getStringField(body, 'otp').trim();

    if (!email || !otp) {
      res.status(400).json({ error: 'Email and 6-digit verification code are required' });
      return;
    }

    const otpKey = `reg:otp:${email}`;
    const raw = await options.redis.get(otpKey);
    if (!raw) {
      res.status(400).json({
        error: 'Verification code has expired or was not requested. Please request a new code.',
      });
      return;
    }

    let intent: RegistrationIntent;
    try {
      intent = JSON.parse(raw) as RegistrationIntent;
    } catch {
      res.status(500).json({ error: 'Failed to parse verification session' });
      return;
    }

    if (intent.attempts >= 3) {
      await options.redis.del(otpKey);
      res.status(400).json({
        error: 'Too many failed attempts. For security, please request a new verification code.',
      });
      return;
    }

    if (intent.otp !== otp) {
      intent.attempts += 1;
      const ttl = await options.redis.ttl(otpKey);
      if (ttl > 0) {
        await options.redis.setEx(otpKey, ttl, JSON.stringify(intent));
      }
      res.status(400).json({
        error: `Invalid verification code. ${3 - intent.attempts} attempt(s) remaining.`,
      });
      return;
    }

    try {
      const user = await options.store.createVerifiedUser({
        email: intent.email,
        passwordHash: intent.passwordHash,
        name: intent.name,
        role: intent.role,
      });

      await options.redis.del(otpKey);
      await options.redis.del(`reg:cooldown:${email}`);

      const tokens = await signTokenPair(user.email, user.role, options.jwtSecret);
      await options.producer
        .publish('user.registered', user.email, {
          AccessToken: tokens.accessToken,
          RefreshToken: tokens.refreshToken,
          CustomerID: user.email,
        })
        .catch((err: unknown) => {
          options.logger.warn({ err, email: user.email }, 'failed to publish user.registered');
        });

      res.status(201).json({
        accessToken: tokens.accessToken,
        refreshToken: tokens.refreshToken,
        customerID: user.email,
        role: user.role,
        name: user.name,
        message: 'Email verified and account created successfully!',
      });
    } catch (err) {
      res.status(500).json({
        error: `Failed to create account: ${err instanceof Error ? err.message : String(err)}`,
      });
    }
  });

  // Go: gateway/http_handler.go:423-490 | Inventory: F07
  app.post('/api/users/register/resend-otp', async (req: Request, res: Response): Promise<void> => {
    const body = asRecord(req.body);
    const email = getStringField(body, 'email').trim().toLowerCase();
    if (!email) {
      res.status(400).json({ error: 'Email is required' });
      return;
    }

    const cooldownKey = `reg:cooldown:${email}`;
    const ttl = await options.redis.ttl(cooldownKey);
    if (ttl > 0) {
      res.status(429).json({
        error: `Please wait ${ttl} seconds before requesting another code.`,
      });
      return;
    }

    const otpKey = `reg:otp:${email}`;
    const raw = await options.redis.get(otpKey);
    if (!raw) {
      res.status(400).json({
        error:
          'Registration session not found or expired. Please fill out the registration form again.',
      });
      return;
    }

    let intent: RegistrationIntent;
    try {
      intent = JSON.parse(raw) as RegistrationIntent;
    } catch {
      res.status(500).json({ error: 'Failed to read registration session' });
      return;
    }

    const newOtp = generateSecureOtp();
    intent.otp = newOtp;
    intent.attempts = 0;
    intent.createdAt = new Date().toISOString();

    await options.redis.setEx(otpKey, 300, JSON.stringify(intent));
    await options.redis.setEx(cooldownKey, 60, '1');

    await options.producer
      .publish('user.otp_requested', intent.email, {
        email: intent.email,
        name: intent.name,
        otp: newOtp,
        expiresInSeconds: 300,
        requestedAt: new Date().toISOString(),
      })
      .catch((err: unknown) => {
        options.logger.warn({ err, email: intent.email }, 'failed to publish user.otp_requested');
      });

    res.status(200).json({
      message: 'A fresh verification code has been dispatched to your email.',
      email: intent.email,
      expiresInSeconds: 300,
      cooldownSeconds: 60,
    });
  });

  // Go: gateway/http_handler.go:491-521 | Inventory: F08
  app.post('/api/users/login', async (req: Request, res: Response): Promise<void> => {
    const body = asRecord(req.body);
    const email = getStringField(body, 'email');
    const password = getStringField(body, 'password');

    try {
      const user = await options.store.getUserByEmail(email);
      if (!user) {
        res.status(404).json({ error: 'user not found' });
        return;
      }

      const ok = await options.store.verifyPassword(user.password, password);
      if (!ok) {
        res.status(401).json({ error: 'invalid credentials' });
        return;
      }

      const tokens = await signTokenPair(user.email, user.role, options.jwtSecret);
      res.status(200).json({
        AccessToken: tokens.accessToken,
        RefreshToken: tokens.refreshToken,
        CustomerID: user.email,
      });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  // Go: gateway/http_handler.go:523-548 | Inventory: F09
  app.post('/api/users/refresh', async (req: Request, res: Response): Promise<void> => {
    const body = asRecord(req.body);
    const refreshToken = getStringField(body, 'refreshToken');
    if (!refreshToken) {
      res.status(401).json({ error: 'Invalid or expired refresh token' });
      return;
    }

    try {
      const claims = await verifyToken(refreshToken, options.jwtSecret, 'refresh');
      const tokens = await signTokenPair(claims.customer_id, claims.role, options.jwtSecret);
      res.status(200).json({
        AccessToken: tokens.accessToken,
        RefreshToken: tokens.refreshToken,
        CustomerID: claims.customer_id,
      });
    } catch {
      res.status(401).json({ error: 'Invalid or expired refresh token' });
    }
  });

  // Go: gateway/http_handler.go:569-601 | Decision: D1 | Inventory: F10
  app.get('/api/auth/google/login', async (req: Request, res: Response): Promise<void> => {
    const rawRedirect = typeof req.query.redirect === 'string' ? req.query.redirect : '/';
    const redirectPath = rawRedirect.startsWith('/') ? rawRedirect : '/';

    if (!options.googleClientId || !options.googleClientSecret) {
      if (!options.enableDevSandbox) {
        res.status(503).json({ error: 'Google OAuth is not configured' });
        return;
      }
      res
        .status(200)
        .type('html')
        .send(renderDevGoogleConsentHtml(options.adminEmail, redirectPath));
      return;
    }

    const state = randomBytes(16).toString('hex');
    await options.redis.setEx(`oauth:state:${state}`, 600, redirectPath);

    const authUrl =
      `https://accounts.google.com/o/oauth2/v2/auth` +
      `?client_id=${encodeURIComponent(options.googleClientId)}` +
      `&redirect_uri=${encodeURIComponent(options.googleRedirectUrl)}` +
      `&response_type=code&scope=${encodeURIComponent('openid email profile')}` +
      `&state=${encodeURIComponent(state)}&access_type=online&prompt=select_account`;

    res.redirect(307, authUrl);
  });

  // Go: gateway/http_handler.go:681-842 | Decision: D1 | Inventory: F11
  app.get('/api/auth/google/callback', async (req: Request, res: Response): Promise<void> => {
    const redirectError = (message: string): void => {
      res.redirect(307, `${options.frontendUrl}/login?error=${encodeURIComponent(message)}`);
    };

    if (typeof req.query.error === 'string' && req.query.error) {
      const desc =
        typeof req.query.error_description === 'string' && req.query.error_description
          ? req.query.error_description
          : 'Authentication was cancelled';
      redirectError(desc);
      return;
    }

    const code = typeof req.query.code === 'string' ? req.query.code : '';
    const state = typeof req.query.state === 'string' ? req.query.state : '';
    if (!code) {
      redirectError('Missing authorization code');
      return;
    }

    let redirectPath = '/';
    if (state) {
      const stored = await options.redis.get(`oauth:state:${state}`);
      if (stored) {
        redirectPath = stored;
        await options.redis.del(`oauth:state:${state}`);
      }
    }
    if (typeof req.query.redirect === 'string' && req.query.redirect.startsWith('/')) {
      redirectPath = req.query.redirect;
    }

    let googleUser: { id: string; email: string; name: string; picture: string };

    if (code.startsWith('mock_')) {
      if (!options.enableDevSandbox) {
        redirectError('Developer sandbox OAuth is disabled');
        return;
      }
      const mockEmail =
        typeof req.query.mock_email === 'string' && req.query.mock_email.trim()
          ? req.query.mock_email.trim().toLowerCase()
          : 'google.user@example.com';
      const mockName =
        typeof req.query.mock_name === 'string' && req.query.mock_name.trim()
          ? req.query.mock_name.trim()
          : 'Google User';
      const mockPicture = typeof req.query.mock_picture === 'string' ? req.query.mock_picture : '';
      googleUser = {
        id: `mock_gid_${Math.floor(Date.now() / 1000)}`,
        email: mockEmail,
        name: mockName,
        picture: mockPicture,
      };
    } else {
      try {
        const tokenResp = await fetchImpl('https://oauth2.googleapis.com/token', {
          method: 'POST',
          headers: { 'content-type': 'application/x-www-form-urlencoded' },
          body: new URLSearchParams({
            code,
            client_id: options.googleClientId,
            client_secret: options.googleClientSecret,
            redirect_uri: options.googleRedirectUrl,
            grant_type: 'authorization_code',
          }),
          signal: AbortSignal.timeout(10_000),
        });
        if (!tokenResp.ok) {
          redirectError('Google authorization code expired or invalid');
          return;
        }
        const tok = (await tokenResp.json()) as { access_token?: string };
        const userResp = await fetchImpl('https://www.googleapis.com/oauth2/v2/userinfo', {
          headers: { authorization: `Bearer ${tok.access_token ?? ''}` },
          signal: AbortSignal.timeout(10_000),
        });
        if (!userResp.ok) {
          redirectError('Failed to fetch Google profile');
          return;
        }
        const profile = (await userResp.json()) as {
          id?: string;
          email?: string;
          name?: string;
          picture?: string;
        };
        googleUser = {
          id: profile.id ?? '',
          email: (profile.email ?? '').trim().toLowerCase(),
          name: profile.name ?? '',
          picture: profile.picture ?? '',
        };
      } catch {
        redirectError('Failed to reach Google token endpoint');
        return;
      }
    }

    if (!googleUser.email) {
      redirectError('Google profile has no verified email');
      return;
    }
    if (!googleUser.name) {
      googleUser.name = googleUser.email.split('@')[0] ?? googleUser.email;
    }

    try {
      const role = resolveRole(googleUser.email, options.adminEmail);
      const { user, isNew } = await options.store.upsertOAuthUser({
        email: googleUser.email,
        name: googleUser.name,
        role,
        provider: 'google',
        providerId: googleUser.id,
        avatarUrl: googleUser.picture,
      });

      const tokens = await signTokenPair(user.email, user.role, options.jwtSecret);
      if (isNew) {
        await options.producer
          .publish('user.registered', user.email, {
            AccessToken: tokens.accessToken,
            RefreshToken: tokens.refreshToken,
            CustomerID: user.email,
          })
          .catch((err: unknown) => {
            options.logger.warn({ err, email: user.email }, 'failed to publish user.registered');
          });
      }

      const target =
        `${options.frontendUrl}/auth/callback` +
        `?access_token=${encodeURIComponent(tokens.accessToken)}` +
        `&refresh_token=${encodeURIComponent(tokens.refreshToken)}` +
        `&role=${encodeURIComponent(user.role)}` +
        `&customer_id=${encodeURIComponent(user.email)}` +
        `&name=${encodeURIComponent(user.name)}` +
        `&avatar_url=${encodeURIComponent(user.avatarUrl ?? '')}` +
        `&redirect=${encodeURIComponent(redirectPath)}`;
      res.redirect(307, target);
    } catch (err) {
      options.logger.error({ err }, 'OAuth user provisioning failed');
      redirectError('Failed to provision account');
    }
  });

  // ---- AUTHENTICATED CUSTOMER ROUTES (F12-F22) ----
  const api = express.Router();
  api.use(createAuthMiddleware(options.jwtSecret));

  api.get('/cart', async (_req: Request, res: Response): Promise<void> => {
    try {
      const cart = await options.cartGateway.getCart(getAuthLocals(res).customerID);
      res.status(200).json(serializeCartHttp(cart));
    } catch (err) {
      writeGrpcError(res, err);
    }
  });

  api.post('/cart/items', async (req: Request, res: Response): Promise<void> => {
    const auth = getAuthLocals(res);
    if (auth.role === 'admin') {
      res.status(403).json({ error: 'administrators are not permitted to add items to cart' });
      return;
    }
    const body = asRecord(req.body);
    try {
      const cart = await options.cartGateway.addItem(auth.customerID, {
        ProductID: getStringField(body, 'ProductID'),
        Quantity: getIntField(body, 'Quantity'),
      });
      res.status(200).json(serializeCartHttp(cart));
    } catch (err) {
      writeGrpcError(res, err);
    }
  });

  api.delete('/cart/items/:productID', async (req: Request, res: Response): Promise<void> => {
    try {
      const cart = await options.cartGateway.removeItem(
        getAuthLocals(res).customerID,
        String(req.params.productID ?? ''),
      );
      res.status(200).json(serializeCartHttp(cart));
    } catch (err) {
      writeGrpcError(res, err);
    }
  });

  api.delete('/cart', async (_req: Request, res: Response): Promise<void> => {
    try {
      const cart = await options.cartGateway.clearCart(getAuthLocals(res).customerID);
      res.status(200).json(serializeCartHttp(cart));
    } catch (err) {
      writeGrpcError(res, err);
    }
  });

  api.get('/inventory', async (_req: Request, res: Response): Promise<void> => {
    try {
      const items = await options.stockGateway.getItems();
      res.status(200).json(items.map(serializeItemHttp));
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  api.post('/customers/:customerID/orders', async (req: Request, res: Response): Promise<void> => {
    const auth = getAuthLocals(res);
    if (auth.role === 'admin') {
      res.status(403).json({ error: 'administrators are not permitted to place customer orders' });
      return;
    }
    const customerID = String(req.params.customerID ?? '');
    if (customerID !== auth.customerID) {
      res.status(403).json({ error: 'not allowed to access this order' });
      return;
    }

    if (!Array.isArray(req.body) || req.body.length === 0) {
      res.status(400).json({ error: 'items must have at least one item' });
      return;
    }

    const items: ProtoItemsWithQuantity[] = [];
    for (const rawItem of req.body as unknown[]) {
      const rec = asRecord(rawItem);
      const id = getStringField(rec, 'ID');
      const qty = getIntField(rec, 'Quantity');
      if (!id) {
        res.status(400).json({ error: 'item ID is required' });
        return;
      }
      if (qty <= 0) {
        res.status(400).json({ error: 'items must have a valid quantity' });
        return;
      }
      items.push({ ID: id, Quantity: qty });
    }

    try {
      const order = await options.ordersGateway.createOrder({ customerID, Items: items });
      res.status(200).json({
        order: serializeOrderHttp(order),
        redirectToURL: `${options.publicURL}/success.html?customerID=${order.customerID}&orderID=${order.ID}`,
      });
    } catch (err) {
      writeGrpcError(res, err);
    }
  });

  api.get('/customers/:customerID/orders', async (req: Request, res: Response): Promise<void> => {
    const auth = getAuthLocals(res);
    const customerID = String(req.params.customerID ?? '');
    if (customerID !== auth.customerID && auth.role !== 'admin') {
      res.status(403).json({ error: 'not allowed to access these orders' });
      return;
    }
    try {
      const orders = await options.ordersGateway.getCustomerOrders(customerID);
      res.status(200).json(orders.map(serializeOrderHttp));
    } catch (err) {
      writeGrpcError(res, err);
    }
  });

  api.get(
    '/customers/:customerID/orders/:orderID',
    async (req: Request, res: Response): Promise<void> => {
      const auth = getAuthLocals(res);
      const customerID = String(req.params.customerID ?? '');
      const orderID = String(req.params.orderID ?? '');
      if (customerID !== auth.customerID && auth.role !== 'admin') {
        res.status(403).json({ error: 'not allowed to access this order' });
        return;
      }
      try {
        const order = await options.ordersGateway.getOrder(orderID, customerID);
        res.status(200).json(serializeOrderHttp(order));
      } catch (err) {
        writeGrpcError(res, err);
      }
    },
  );

  api.get(
    '/customers/:customerID/orders/:orderID/status',
    async (req: Request, res: Response): Promise<void> => {
      const auth = getAuthLocals(res);
      const customerID = String(req.params.customerID ?? '');
      const orderID = String(req.params.orderID ?? '');
      if (customerID !== auth.customerID && auth.role !== 'admin') {
        res.status(403).json({ error: 'not allowed to access this order' });
        return;
      }
      try {
        const order = await options.ordersGateway.getOrder(orderID, customerID);
        res.status(200).json({ status: order.Status });
      } catch (err) {
        writeGrpcError(res, err);
      }
    },
  );

  api.post(
    '/customers/:customerID/orders/:orderID/verify-payment',
    async (req: Request, res: Response): Promise<void> => {
      const auth = getAuthLocals(res);
      const customerID = String(req.params.customerID ?? '');
      const orderID = String(req.params.orderID ?? '');
      if (customerID !== auth.customerID && auth.role !== 'admin') {
        res.status(403).json({ error: 'not allowed to access this order' });
        return;
      }

      try {
        const order = await options.ordersGateway.getOrder(orderID, customerID);
        if (order.Status === 'paid' || order.Status === 'ready') {
          res.status(200).json({ status: order.Status, verified: true });
          return;
        }
      } catch {
        // Match Go gateway/http_handler.go:986: proceed to payments verify even if GetOrder errors
      }

      try {
        const resp = await fetchImpl(
          `${options.paymentsHttpAddr.replace(/\/+$/, '')}/verify-payment`,
          {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ orderID, customerID }),
            signal: AbortSignal.timeout(10_000),
          },
        );
        const text = await resp.text();
        res.status(resp.status).type('application/json').send(text);
      } catch (err) {
        res.status(502).json({
          error: `failed to reach payments service: ${err instanceof Error ? err.message : String(err)}`,
        });
      }
    },
  );

  api.post(
    '/customers/:customerID/orders/:orderID/cancel',
    async (req: Request, res: Response): Promise<void> => {
      const auth = getAuthLocals(res);
      const customerID = String(req.params.customerID ?? '');
      const orderID = String(req.params.orderID ?? '');
      if (customerID !== auth.customerID && auth.role !== 'admin') {
        res.status(403).json({ error: 'not allowed to cancel this order' });
        return;
      }

      let order;
      try {
        order = await options.ordersGateway.getOrder(orderID, customerID);
      } catch (err) {
        writeGrpcError(res, err);
        return;
      }

      if (order.Status === 'ready') {
        res.status(400).json({ error: 'order has already been prepared and completed' });
        return;
      }
      if (order.Status === 'cancelled' || order.Status === 'refunded') {
        res.status(400).json({ error: 'order is already cancelled' });
        return;
      }

      try {
        await options.producer.publish('order.cancelled', order.ID, serializeOrderHttp(order));
        res.status(200).json({
          message: 'Cancellation Saga initiated successfully',
          status: 'cancelled',
          orderID,
        });
      } catch (err) {
        res.status(500).json({
          error: `failed to initiate cancellation saga: ${err instanceof Error ? err.message : String(err)}`,
        });
      }
    },
  );

  app.use('/api', api);

  // ---- ADMIN ROUTES (F23-F27) ----
  const admin = express.Router();
  admin.use(createAuthMiddleware(options.jwtSecret), adminAuthMiddleware);

  admin.post('/inventory', async (req: Request, res: Response): Promise<void> => {
    const body = asRecord(req.body);
    const id = getStringField(body, 'ID');
    const name = getStringField(body, 'Name');
    const quantity = getIntField(body, 'Quantity');
    let price = getIntField(body, 'Price');

    if (!id) {
      res.status(400).json({ error: 'item ID is required' });
      return;
    }
    if (!name) {
      res.status(400).json({ error: 'item Name is required' });
      return;
    }
    if (quantity < 0) {
      res.status(400).json({ error: 'item Quantity cannot be negative' });
      return;
    }
    if (price < 100) price = 9900;

    const item: ProtoItem = {
      ID: id,
      Name: name,
      Quantity: quantity,
      PriceID: getStringField(body, 'PriceID'),
      Price: String(price),
    };

    try {
      const created = await options.stockGateway.createItem(item);
      res.status(201).json(serializeItemHttp(created));
    } catch (err) {
      writeGrpcError(res, err);
    }
  });

  admin.put('/inventory/:id', async (req: Request, res: Response): Promise<void> => {
    const id = String(req.params.id ?? '');
    if (!id) {
      res.status(400).json({ error: 'item ID is required' });
      return;
    }
    const body = asRecord(req.body);
    const quantity = getIntField(body, 'Quantity');
    if (quantity < 0) {
      res.status(400).json({ error: 'item Quantity cannot be negative' });
      return;
    }
    const item: ProtoItem = {
      ID: id,
      Name: getStringField(body, 'Name'),
      Quantity: quantity,
      PriceID: getStringField(body, 'PriceID'),
      Price: String(getIntField(body, 'Price')),
    };

    try {
      const updated = await options.stockGateway.updateItem(item);
      res.status(200).json(serializeItemHttp(updated));
    } catch (err) {
      writeGrpcError(res, err);
    }
  });

  admin.get('/orders', async (_req: Request, res: Response): Promise<void> => {
    try {
      const orders = await options.ordersGateway.getCustomerOrders('');
      res.status(200).json(orders.map(serializeOrderHttp));
    } catch (err) {
      writeGrpcError(res, err);
    }
  });

  admin.post('/orders/:orderID/cancel', async (req: Request, res: Response): Promise<void> => {
    const orderID = String(req.params.orderID ?? '');
    let order;
    try {
      order = await options.ordersGateway.getOrder(orderID, '');
    } catch (err) {
      writeGrpcError(res, err);
      return;
    }
    try {
      await options.producer.publish('order.cancelled', order.ID, serializeOrderHttp(order));
      res.status(200).json({
        message: 'Admin cancellation Saga initiated successfully',
        status: 'cancelled',
        orderID,
      });
    } catch (err) {
      res.status(500).json({
        error: `failed to initiate cancellation saga: ${err instanceof Error ? err.message : String(err)}`,
      });
    }
  });

  admin.get('/analytics', async (_req: Request, res: Response): Promise<void> => {
    try {
      const orders = await options.ordersGateway.getCustomerOrders('');
      const statusBreakdown: Record<string, number> = {};
      for (const order of orders) {
        const key = (order.Status || 'pending').toLowerCase();
        statusBreakdown[key] = (statusBreakdown[key] ?? 0) + 1;
      }
      res.status(200).json({
        message: 'admin get analytics',
        orderVolume: orders.length,
        statusBreakdown,
      });
    } catch {
      res.status(200).json({
        message: 'admin get analytics',
        orderVolume: 0,
        statusBreakdown: {},
      });
    }
  });

  app.use('/api/admin', admin);

  // Translate Express malformed JSON errors to 400 matching Go.
  app.use((err: Error & { status?: number }, _req: Request, res: Response, _next: NextFunction) => {
    if (err instanceof SyntaxError) {
      res.status(400).json({ error: 'Invalid request payload' });
      return;
    }
    res.status(500).json({ error: err.message });
  });

  return app;
}

export async function startGatewayHttpServer(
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
