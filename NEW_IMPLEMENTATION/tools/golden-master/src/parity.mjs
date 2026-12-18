import { createHmac } from 'node:crypto';
import { execSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import grpc from '@grpc/grpc-js';
import protoLoader from '@grpc/proto-loader';
import { diffNormalized, normalizeValue } from './normalizer.mjs';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(__dirname, '..');
const PROTO_PATH = resolve(ROOT, '..', '..', '..', 'ORIGINAL_PROJECT', 'Order-Management-service---go-Microservices', 'common', 'api', 'oms.proto');
const RECORDINGS_PATH = resolve(ROOT, 'recordings', 'golden.json');

const GATEWAY_URL = process.env.GATEWAY_URL || 'http://localhost:8080';
const PAYMENTS_URL = process.env.PAYMENTS_URL || 'http://localhost:8081';
const WEBHOOK_SECRET = process.env.RAZORPAY_WEBHOOK_SECRET || 'baseline_placeholder_webhook_secret';
const REDIS_CONTAINER = process.env.REDIS_CONTAINER || 'stratum-baseline-redis-1';

const mode = process.argv.includes('--record') ? 'record' : 'verify';

const pkgDef = protoLoader.loadSync(PROTO_PATH, {
  keepCase: true,
  longs: String,
  enums: String,
  defaults: true,
  oneofs: true,
});
const api = grpc.loadPackageDefinition(pkgDef).api;

function grpcCall(client, method, req) {
  return new Promise((resolvePromise, rejectPromise) => {
    const deadline = new Date(Date.now() + 5000);
    client[method](req, { deadline }, (err, res) => {
      if (err) rejectPromise(err);
      else resolvePromise(res);
    });
  });
}

async function httpCall(name, method, url, body, headers = {}) {
  await sleep(250);
  const h = { ...headers };
  if (body !== undefined && !h['Content-Type']) h['Content-Type'] = 'application/json';
  const res = await fetch(url, {
    method,
    headers: h,
    redirect: 'manual',
    body: body === undefined ? undefined : (typeof body === 'string' ? body : JSON.stringify(body)),
  });
  const text = await res.text();
  let parsed = text;
  try { parsed = text ? JSON.parse(text) : null; } catch { /* keep text */ }
  return { name, status: res.status, body: parsed };
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function runSuite() {
  const steps = [];
  const runId = `${Date.now()}_${Math.floor(Math.random() * 10000)}`;
  const email = `parity_${runId}@stratum.local`;
  const password = 'Password123!';
  const adminEmail = `admin_${runId}@stratum.com`;

  const recordStep = (name, status, payload) => {
    steps.push({ name, status, payload: normalizeValue(payload) });
  };

  // --- 1. HTTP Auth & OTP flow ---
  const sendOtp = await httpCall('http-send-otp', 'POST', `${GATEWAY_URL}/api/users/register/send-otp`, {
    name: 'Parity User', email, password,
  });
  recordStep(sendOtp.name, sendOtp.status, sendOtp.body);

  const rawIntent = execSync(`docker exec ${REDIS_CONTAINER} redis-cli GET "reg:otp:${email}"`).toString().trim();
  const intent = JSON.parse(rawIntent);

  const verifyOtp = await httpCall('http-verify-otp', 'POST', `${GATEWAY_URL}/api/users/register/verify-otp`, {
    email, otp: intent.otp,
  });
  recordStep(verifyOtp.name, verifyOtp.status, verifyOtp.body);
  const token = verifyOtp.body.accessToken;
  const refreshToken = verifyOtp.body.refreshToken;
  const authHeader = { Authorization: `Bearer ${token}` };

  const login = await httpCall('http-login', 'POST', `${GATEWAY_URL}/api/users/login`, { Email: email, Password: password });
  recordStep(login.name, login.status, login.body);

  const refresh = await httpCall('http-refresh', 'POST', `${GATEWAY_URL}/api/users/refresh`, { refreshToken });
  recordStep(refresh.name, refresh.status, refresh.body);

  const unauthOrders = await httpCall('http-unauth-401', 'GET', `${GATEWAY_URL}/api/cart`);
  recordStep(unauthOrders.name, unauthOrders.status, unauthOrders.body);

  const googleLogin = await httpCall('http-google-login', 'GET', `${GATEWAY_URL}/api/auth/google/login`);
  recordStep(googleLogin.name, googleLogin.status, { isHtml: typeof googleLogin.body === 'string' && googleLogin.body.includes('Dev Sandbox') });

  // --- 2. HTTP Inventory & Cart ---
  const inv = await httpCall('http-get-inventory', 'GET', `${GATEWAY_URL}/api/inventory`, undefined, authHeader);
  recordStep(inv.name, inv.status, { countGreaterZero: Array.isArray(inv.body) && inv.body.length >= 3 });

  const cartAdd = await httpCall('http-cart-add', 'POST', `${GATEWAY_URL}/api/cart/items`, { ProductID: '1', Quantity: 2 }, authHeader);
  recordStep(cartAdd.name, cartAdd.status, cartAdd.body);

  const cartGet = await httpCall('http-cart-get', 'GET', `${GATEWAY_URL}/api/cart`, undefined, authHeader);
  recordStep(cartGet.name, cartGet.status, cartGet.body);

  const cartRem = await httpCall('http-cart-remove', 'DELETE', `${GATEWAY_URL}/api/cart/items/1`, undefined, authHeader);
  recordStep(cartRem.name, cartRem.status, cartRem.body);

  const cartClr = await httpCall('http-cart-clear', 'DELETE', `${GATEWAY_URL}/api/cart`, undefined, authHeader);
  recordStep(cartClr.name, cartClr.status, cartClr.body);

  // --- 3. HTTP Orders + Webhook + Kitchen + Cancel ---
  const createOrder = await httpCall('http-create-order', 'POST', `${GATEWAY_URL}/api/customers/${encodeURIComponent(email)}/orders`, [{ ID: '1', Quantity: 1 }], authHeader);
  recordStep(createOrder.name, createOrder.status, createOrder.body);
  if (!createOrder.body?.order?.ID) {
    throw new Error(`create-order failed (${createOrder.status}): ${JSON.stringify(createOrder.body)}`);
  }
  const orderId = createOrder.body.order.ID;

  await sleep(1200);
  const getOrder = await httpCall('http-get-order', 'GET', `${GATEWAY_URL}/api/customers/${encodeURIComponent(email)}/orders/${orderId}`, undefined, authHeader);
  recordStep(getOrder.name, getOrder.status, getOrder.body);

  const getStatus = await httpCall('http-get-order-status', 'GET', `${GATEWAY_URL}/api/customers/${encodeURIComponent(email)}/orders/${orderId}/status`, undefined, authHeader);
  recordStep(getStatus.name, getStatus.status, getStatus.body);

  // Signed Razorpay webhook against payments :8081
  const webhookPayload = JSON.stringify({
    event: 'payment_link.paid',
    payload: { payment_link: { entity: { reference_id: `${orderId}_1`, notes: { order_id: orderId, customer_id: email } } } },
  });
  const sig = createHmac('sha256', WEBHOOK_SECRET).update(webhookPayload).digest('hex');
  const webhookRes = await httpCall('http-payments-webhook', 'POST', `${PAYMENTS_URL}/webhook`, webhookPayload, {
    'Content-Type': 'application/json',
    'X-Razorpay-Signature': sig,
    'x-razorpay-event-id': `evt_${runId}`,
  });
  recordStep(webhookRes.name, webhookRes.status, webhookRes.body);

  // Wait for kitchen cookOrder (5s) -> ready
  await sleep(6000);
  const getOrderReady = await httpCall('http-get-order-ready', 'GET', `${GATEWAY_URL}/api/customers/${encodeURIComponent(email)}/orders/${orderId}`, undefined, authHeader);
  recordStep(getOrderReady.name, getOrderReady.status, getOrderReady.body);

  // Cancel order 2
  const createOrder2 = await httpCall('http-create-order-2', 'POST', `${GATEWAY_URL}/api/customers/${encodeURIComponent(email)}/orders`, [{ ID: '2', Quantity: 1 }], authHeader);
  const order2Id = createOrder2.body.order.ID;
  await sleep(800);
  const cancelOrder2 = await httpCall('http-cancel-order', 'POST', `${GATEWAY_URL}/api/customers/${encodeURIComponent(email)}/orders/${order2Id}/cancel`, {}, authHeader);
  recordStep(cancelOrder2.name, cancelOrder2.status, cancelOrder2.body);
  await sleep(1200);
  const getOrder2 = await httpCall('http-get-order-cancelled', 'GET', `${GATEWAY_URL}/api/customers/${encodeURIComponent(email)}/orders/${order2Id}`, undefined, authHeader);
  recordStep(getOrder2.name, getOrder2.status, getOrder2.body);

  // --- 4. Admin routes (register via direct /register with admin@stratum.com) ---
  const adminReg = await httpCall('http-register-admin', 'POST', `${GATEWAY_URL}/api/users/register`, {
    Email: 'admin@stratum.com', Password: password, Name: 'Admin',
  });
  let adminToken = adminReg.body?.AccessToken;
  if (!adminToken) {
    const adminLogin = await httpCall('http-login-admin', 'POST', `${GATEWAY_URL}/api/users/login`, {
      Email: 'admin@stratum.com', Password: password,
    });
    adminToken = adminLogin.body?.AccessToken;
  }
  const adminHeader = { Authorization: `Bearer ${adminToken}` };
  const adminOrders = await httpCall('http-admin-orders', 'GET', `${GATEWAY_URL}/api/admin/orders`, undefined, adminHeader);
  recordStep(adminOrders.name, adminOrders.status, { isArray: Array.isArray(adminOrders.body) && adminOrders.body.length > 0 });

  const adminAnalytics = await httpCall('http-admin-analytics', 'GET', `${GATEWAY_URL}/api/admin/analytics`, undefined, adminHeader);
  recordStep(adminAnalytics.name, adminAnalytics.status, adminAnalytics.body);

  // --- 5. Direct gRPC contract checks ---
  const stockClient = new api.StockService('localhost:2002', grpc.credentials.createInsecure());
  const cartClient = new api.CartService('localhost:2005', grpc.credentials.createInsecure());
  const ordersClient = new api.OrderService('localhost:2000', grpc.credentials.createInsecure());

  const gStockCheck = await grpcCall(stockClient, 'CheckIfItemIsInStock', { Items: [{ ID: '1', Quantity: 1 }] });
  recordStep('grpc-stock-check', 0, gStockCheck);

  const gStockGet = await grpcCall(stockClient, 'GetItems', { ItemIDs: ['1', '2'] });
  recordStep('grpc-stock-get', 0, { count: gStockGet.Items.length });

  const gCartAdd = await grpcCall(cartClient, 'AddItem', { CustomerID: `grpc_${runId}`, Item: { ProductID: '1', Quantity: 3 } });
  recordStep('grpc-cart-add', 0, gCartAdd);
  await grpcCall(cartClient, 'ClearCart', { CustomerID: `grpc_${runId}` });

  const gOrderGet = await grpcCall(ordersClient, 'GetOrder', { OrderID: orderId, CustomerID: email });
  recordStep('grpc-orders-get', 0, gOrderGet);

  stockClient.close();
  cartClient.close();
  ordersClient.close();

  return steps;
}

const steps = await runSuite();

if (mode === 'record') {
  mkdirSync(dirname(RECORDINGS_PATH), { recursive: true });
  writeFileSync(RECORDINGS_PATH, JSON.stringify(steps, null, 2));
  console.log(`Recorded ${steps.length} golden parity steps to ${RECORDINGS_PATH}`);
} else {
  if (!existsSync(RECORDINGS_PATH)) {
    console.error(`Missing golden recording at ${RECORDINGS_PATH}. Run with --record first.`);
    process.exit(1);
  }
  const expected = JSON.parse(readFileSync(RECORDINGS_PATH, 'utf8'));
  const diffs = diffNormalized(expected, steps);
  if (diffs.length > 0) {
    console.error('PARITY DIFFS FOUND:', JSON.stringify(diffs, null, 2));
    process.exit(1);
  }
  console.log(`PARITY PASSED: ${steps.length} steps matched golden recording with 0 diffs.`);
}
