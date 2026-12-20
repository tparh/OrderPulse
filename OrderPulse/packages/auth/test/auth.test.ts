import { describe, expect, it } from 'vitest';
import { hashPassword, signTokenPair, verifyPassword, verifyToken } from '../src/index.js';

const TEST_SECRET = 'baseline_placeholder_jwt_secret_key_for_p0_only';

describe('@stratum/auth', () => {
  it('signs and verifies access & refresh tokens with Go CustomClaims shape', async () => {
    const pair = await signTokenPair('alice@stratum.local', 'customer', TEST_SECRET);
    const access = await verifyToken(pair.accessToken, TEST_SECRET, 'access');
    const refresh = await verifyToken(pair.refreshToken, TEST_SECRET, 'refresh');

    expect(access.customer_id).toBe('alice@stratum.local');
    expect(access.role).toBe('customer');
    expect(access.token_type).toBe('access');
    expect(refresh.token_type).toBe('refresh');

    await expect(verifyToken(pair.accessToken, TEST_SECRET, 'refresh')).rejects.toThrow(
      /token_type/,
    );
  });

  it('hashes and verifies passwords with bcrypt cost 10 (including $2a$10$)', async () => {
    const hash = await hashPassword('StratumPass123!');
    expect(hash.startsWith('$2b$10$') || hash.startsWith('$2a$10$')).toBe(true);
    expect(await verifyPassword('StratumPass123!', hash)).toBe(true);
    expect(await verifyPassword('WrongPass', hash)).toBe(false);

    const goPrefixHash = `$2a$${hash.slice(4)}`;
    expect(await verifyPassword('StratumPass123!', goPrefixHash)).toBe(true);
  });
});
