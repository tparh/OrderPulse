import { Redis } from 'ioredis';

export interface GatewayRedis {
  get(key: string): Promise<string | null>;
  setEx(key: string, ttlSeconds: number, value: string): Promise<void>;
  del(key: string): Promise<void>;
  ttl(key: string): Promise<number>;
  close(): Promise<void>;
}

// Go: gateway/main.go:98-101 | Inventory: F05-F07, F10-F11
export class IoRedisGatewayClient implements GatewayRedis {
  private readonly client: Redis;

  constructor(redisAddr: string) {
    const [host, portStr] = redisAddr.split(':');
    this.client = new Redis({
      host: host || 'localhost',
      port: Number.parseInt(portStr ?? '6379', 10) || 6379,
      maxRetriesPerRequest: 3,
    });
  }

  async get(key: string): Promise<string | null> {
    return this.client.get(key);
  }

  async setEx(key: string, ttlSeconds: number, value: string): Promise<void> {
    await this.client.set(key, value, 'EX', ttlSeconds);
  }

  async del(key: string): Promise<void> {
    await this.client.del(key);
  }

  async ttl(key: string): Promise<number> {
    return this.client.ttl(key);
  }

  async close(): Promise<void> {
    await this.client.quit();
  }
}
