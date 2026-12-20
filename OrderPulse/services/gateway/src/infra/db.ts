import { randomBytes } from 'node:crypto';
import { hashPassword, verifyPassword } from '@stratum/auth';
import pg from 'pg';

export interface UserModel {
  id: string;
  email: string;
  password: string;
  name: string;
  role: string;
  provider?: string;
  providerId?: string;
  avatarUrl?: string;
}

export interface GatewayStore {
  init(): Promise<void>;
  createUser(u: { email: string; password: string; name: string; role: string }): Promise<UserModel>;
  createVerifiedUser(u: {
    email: string;
    passwordHash: string;
    name: string;
    role: string;
  }): Promise<UserModel>;
  getUserByEmail(email: string): Promise<UserModel | null>;
  emailExists(email: string): Promise<boolean>;
  upsertOAuthUser(u: {
    email: string;
    name: string;
    role: string;
    provider: string;
    providerId: string;
    avatarUrl: string;
  }): Promise<{ user: UserModel; isNew: boolean }>;
  verifyPassword(hashedPassword: string, password: string): Promise<boolean>;
  close(): Promise<void>;
}

// Go: gateway/store.go:13-159 | Baseline: baseline/schema/gateway.sql | Inventory: F04-F11
export class PostgresGatewayStore implements GatewayStore {
  private readonly pool: pg.Pool;

  constructor(connectionString: string) {
    this.pool = new pg.Pool({ connectionString });
  }

  async init(): Promise<void> {
    await this.pool.query('SELECT 1');
    await this.pool.query(`
      CREATE TABLE IF NOT EXISTS users (
        id SERIAL PRIMARY KEY,
        email VARCHAR(255) UNIQUE NOT NULL,
        password VARCHAR(255) NOT NULL,
        name VARCHAR(255) NOT NULL,
        role VARCHAR(50) NOT NULL DEFAULT 'customer',
        is_verified BOOLEAN DEFAULT TRUE,
        email_verified_at TIMESTAMPTZ DEFAULT NOW(),
        provider VARCHAR(50) DEFAULT 'local',
        provider_id VARCHAR(255),
        avatar_url VARCHAR(500)
      );
      ALTER TABLE users ADD COLUMN IF NOT EXISTS role VARCHAR(50) NOT NULL DEFAULT 'customer';
      ALTER TABLE users ADD COLUMN IF NOT EXISTS is_verified BOOLEAN DEFAULT TRUE;
      ALTER TABLE users ADD COLUMN IF NOT EXISTS email_verified_at TIMESTAMPTZ DEFAULT NOW();
      ALTER TABLE users ADD COLUMN IF NOT EXISTS provider VARCHAR(50) DEFAULT 'local';
      ALTER TABLE users ADD COLUMN IF NOT EXISTS provider_id VARCHAR(255);
      ALTER TABLE users ADD COLUMN IF NOT EXISTS avatar_url VARCHAR(500);
    `);
  }

  async createUser(u: {
    email: string;
    password: string;
    name: string;
    role: string;
  }): Promise<UserModel> {
    const hashed = await hashPassword(u.password);
    const res = await this.pool.query<{ id: number }>(
      'INSERT INTO users (email, password, name, role) VALUES ($1, $2, $3, $4) RETURNING id',
      [u.email, hashed, u.name, u.role],
    );
    return {
      id: String(res.rows[0]?.id ?? ''),
      email: u.email,
      password: hashed,
      name: u.name,
      role: u.role,
    };
  }

  async createVerifiedUser(u: {
    email: string;
    passwordHash: string;
    name: string;
    role: string;
  }): Promise<UserModel> {
    const res = await this.pool.query<{ id: number }>(
      'INSERT INTO users (email, password, name, role, is_verified, email_verified_at) VALUES ($1, $2, $3, $4, TRUE, NOW()) RETURNING id',
      [u.email, u.passwordHash, u.name, u.role],
    );
    return {
      id: String(res.rows[0]?.id ?? ''),
      email: u.email,
      password: u.passwordHash,
      name: u.name,
      role: u.role,
    };
  }

  async getUserByEmail(email: string): Promise<UserModel | null> {
    const res = await this.pool.query<{
      id: number;
      email: string;
      password: string;
      name: string;
      role: string;
      provider: string | null;
      provider_id: string | null;
      avatar_url: string | null;
    }>(
      'SELECT id, email, password, name, role, provider, provider_id, avatar_url FROM users WHERE email = $1',
      [email],
    );
    const row = res.rows[0];
    if (!row) return null;
    return {
      id: String(row.id),
      email: row.email,
      password: row.password,
      name: row.name,
      role: row.role,
      ...(row.provider ? { provider: row.provider } : {}),
      ...(row.provider_id ? { providerId: row.provider_id } : {}),
      ...(row.avatar_url ? { avatarUrl: row.avatar_url } : {}),
    };
  }

  async emailExists(email: string): Promise<boolean> {
    const res = await this.pool.query<{ exists: boolean }>(
      'SELECT EXISTS(SELECT 1 FROM users WHERE email = $1) AS exists',
      [email],
    );
    return res.rows[0]?.exists === true;
  }

  async upsertOAuthUser(u: {
    email: string;
    name: string;
    role: string;
    provider: string;
    providerId: string;
    avatarUrl: string;
  }): Promise<{ user: UserModel; isNew: boolean }> {
    const existing = await this.getUserByEmail(u.email);
    if (existing) {
      const res = await this.pool.query<{ id: number; name: string; role: string }>(
        `UPDATE users
         SET provider = CASE WHEN provider IS NULL OR provider = 'local' THEN $1 ELSE provider END,
             provider_id = COALESCE(provider_id, $2),
             avatar_url = COALESCE(avatar_url, $3),
             name = CASE WHEN name = '' THEN $4 ELSE name END,
             is_verified = TRUE
         WHERE email = $5
         RETURNING id, name, role`,
        [u.provider, u.providerId, u.avatarUrl, u.name, u.email],
      );
      const row = res.rows[0]!;
      return {
        isNew: false,
        user: {
          id: String(row.id),
          email: u.email,
          password: existing.password,
          name: row.name,
          role: row.role,
          provider: u.provider,
          providerId: u.providerId,
          avatarUrl: u.avatarUrl,
        },
      };
    }

    const randomPassword = randomBytes(24).toString('base64');
    const hashed = await hashPassword(randomPassword);
    const res = await this.pool.query<{ id: number }>(
      `INSERT INTO users (email, password, name, role, is_verified, email_verified_at, provider, provider_id, avatar_url)
       VALUES ($1, $2, $3, $4, TRUE, NOW(), $5, $6, $7)
       RETURNING id`,
      [u.email, hashed, u.name, u.role, u.provider, u.providerId, u.avatarUrl],
    );
    return {
      isNew: true,
      user: {
        id: String(res.rows[0]?.id ?? ''),
        email: u.email,
        password: hashed,
        name: u.name,
        role: u.role,
        provider: u.provider,
        providerId: u.providerId,
        avatarUrl: u.avatarUrl,
      },
    };
  }

  async verifyPassword(hashedPassword: string, password: string): Promise<boolean> {
    return verifyPassword(password, hashedPassword);
  }

  async close(): Promise<void> {
    await this.pool.end();
  }
}
