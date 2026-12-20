const JWT_RE = /^eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/;
const ISO_TS_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}/;
const NUMERIC_ID_FIELDS = new Set(['ID', 'id', 'orderID', 'orderId']);
const VOLATILE_STRING_FIELDS = new Set([
  'AccessToken', 'accessToken',
  'RefreshToken', 'refreshToken',
  'PaymentLink', 'paymentLink',
  'RedirectToURL', 'redirectToURL',
  'customerID', 'CustomerID', 'email',
  'message',
]);

export function normalizeValue(val, key = '') {
  if (val === null || val === undefined) return val;
  if (Array.isArray(val)) return val.map((item) => normalizeValue(item, key));
  if (typeof val === 'object') {
    const out = {};
    for (const k of Object.keys(val).sort()) {
      out[k] = normalizeValue(val[k], k);
    }
    return out;
  }
  if (typeof val === 'string') {
    if (JWT_RE.test(val)) return '<JWT>';
    if (ISO_TS_RE.test(val)) return '<TIMESTAMP>';
    if (NUMERIC_ID_FIELDS.has(key) && /^\d+$/.test(val)) return '<ID>';
    if (VOLATILE_STRING_FIELDS.has(key)) {
      if (key === 'message' && val.includes('wait')) return '<COOLDOWN_MSG>';
      if (key !== 'message') return `<${key.toUpperCase()}>`;
    }
    return val;
  }
  if (typeof val === 'number') {
    if (key === 'orderVolume' || key === 'ready' || key === 'refunded' || key === 'paid' || key === 'pending' || key === 'cancelled') {
      return '<COUNT>';
    }
    return val;
  }
  return val;
}

export function diffNormalized(expected, actual, path = '$') {
  const diffs = [];
  if (typeof expected !== typeof actual || Array.isArray(expected) !== Array.isArray(actual)) {
    diffs.push({ path, expected, actual });
    return diffs;
  }
  if (expected === null || typeof expected !== 'object') {
    if (expected !== actual) diffs.push({ path, expected, actual });
    return diffs;
  }
  if (Array.isArray(expected)) {
    if (expected.length !== actual.length) {
      diffs.push({ path: `${path}.length`, expected: expected.length, actual: actual.length });
      return diffs;
    }
    for (let i = 0; i < expected.length; i++) {
      diffs.push(...diffNormalized(expected[i], actual[i], `${path}[${i}]`));
    }
    return diffs;
  }
  const keys = new Set([...Object.keys(expected), ...Object.keys(actual)]);
  for (const k of keys) {
    if (!(k in expected)) diffs.push({ path: `${path}.${k}`, expected: '<MISSING>', actual: actual[k] });
    else if (!(k in actual)) diffs.push({ path: `${path}.${k}`, expected: expected[k], actual: '<MISSING>' });
    else diffs.push(...diffNormalized(expected[k], actual[k], `${path}.${k}`));
  }
  return diffs;
}
