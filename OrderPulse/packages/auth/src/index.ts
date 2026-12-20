import * as jose from 'jose';
import bcrypt from 'bcrypt';

export type TokenType = 'access' | 'refresh';

export interface CustomClaims {
  customer_id: string;
  role: string;
  token_type: TokenType;
  exp?: number;
  iat?: number;
  nbf?: number;
}

export interface TokenPair {
  accessToken: string;
  refreshToken: string;
}

const ACCESS_TTL_SECONDS = 10 * 60; // Go: 10 * time.Minute (common/auth/jwt.go:35)
const REFRESH_TTL_SECONDS = 10 * 24 * 60 * 60; // Go: 10 * 24 * time.Hour (common/auth/jwt.go:51)
const BCRYPT_COST = 10; // Go: bcrypt.DefaultCost (gateway/store.go:69)

/**
 * Signs an HS256 JWT with exact Go CustomClaims layout.
 * // Go: common/auth/jwt.go:29-61 | Inventory: F02, F08, F09
 */
export async function signToken(
  customerId: string,
  role: string,
  tokenType: TokenType,
  secret: string,
  ttlSeconds?: number,
): Promise<string> {
  const effectiveTtl =
    ttlSeconds ?? (tokenType === 'access' ? ACCESS_TTL_SECONDS : REFRESH_TTL_SECONDS);
  const nowSec = Math.floor(Date.now() / 1000);
  const secretBytes = new TextEncoder().encode(secret);

  return new jose.SignJWT({
    customer_id: customerId,
    role,
    token_type: tokenType,
  })
    .setProtectedHeader({ alg: 'HS256', typ: 'JWT' })
    .setIssuedAt(nowSec)
    .setNotBefore(nowSec)
    .setExpirationTime(nowSec + effectiveTtl)
    .sign(secretBytes);
}

/**
 * Signs both access (10m) and refresh (10d) tokens.
 * // Go: common/auth/jwt.go:29-61 | Inventory: F08
 */
export async function signTokenPair(
  customerId: string,
  role: string,
  secret: string,
): Promise<TokenPair> {
  const [accessToken, refreshToken] = await Promise.all([
    signToken(customerId, role, 'access', secret, ACCESS_TTL_SECONDS),
    signToken(customerId, role, 'refresh', secret, REFRESH_TTL_SECONDS),
  ]);
  return { accessToken, refreshToken };
}

/**
 * Verifies an HS256 JWT and validates required Go CustomClaims fields.
 * // Go: common/auth/jwt.go:64-98 | Inventory: F02, F09
 */
export async function verifyToken(
  token: string,
  secret: string,
  expectedType?: TokenType,
  clockToleranceSeconds = 0,
): Promise<CustomClaims> {
  const secretBytes = new TextEncoder().encode(secret);
  const { payload } = await jose.jwtVerify(token, secretBytes, {
    algorithms: ['HS256'],
    clockTolerance: clockToleranceSeconds,
  });

  const customerId = payload['customer_id'];
  const role = payload['role'];
  const tokenType = payload['token_type'];

  if (typeof customerId !== 'string' || typeof role !== 'string') {
    throw new Error('Invalid token claims: missing customer_id or role');
  }
  if (tokenType !== 'access' && tokenType !== 'refresh') {
    throw new Error('Invalid token claims: invalid token_type');
  }
  if (expectedType && tokenType !== expectedType) {
    throw new Error(`Invalid token_type: expected ${expectedType}, got ${tokenType}`);
  }

  return {
    customer_id: customerId,
    role,
    token_type: tokenType,
    ...(payload.exp !== undefined ? { exp: payload.exp } : {}),
    ...(payload.iat !== undefined ? { iat: payload.iat } : {}),
    ...(payload.nbf !== undefined ? { nbf: payload.nbf } : {}),
  };
}

/**
 * Hashes a password asynchronously with bcrypt cost 10 (compatible with Go bcrypt.DefaultCost).
 * // Go: gateway/store.go:69 | Inventory: F04, F06
 */
export async function hashPassword(password: string): Promise<string> {
  return bcrypt.hash(password, BCRYPT_COST);
}

/**
 * Verifies a plaintext password against a bcrypt hash ($2a$ or $2b$).
 * // Go: gateway/store.go:157-159 | Inventory: F08
 */
export async function verifyPassword(password: string, hash: string): Promise<boolean> {
  return bcrypt.compare(password, hash);
}
