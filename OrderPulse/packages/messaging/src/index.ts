import { KafkaJS } from '@confluentinc/kafka-javascript';
import { context, extractTraceContext, injectTraceHeaders } from '@stratum/telemetry';

export const RETRY_HEADER = 'x-retry-count';
export const DLQ_TOPIC = 'dlq.main';
export const DEFAULT_MAX_RETRIES = 3;

export interface KafkaMessageContext {
  topic: string;
  partition: number;
  offset: string;
  key: string | null;
  value: string;
  headers: Record<string, string>;
}

export interface ProducerHandle {
  publish: (
    topic: string,
    key: string,
    value: string | object,
    headers?: Record<string, string>,
  ) => Promise<void>;
  disconnect: () => Promise<void>;
}

export interface ConsumerOptions {
  brokers: string[];
  groupId: string;
  topics: string[];
  handler: (msg: KafkaMessageContext) => Promise<void>;
  maxRetries?: number;
  retryBaseDelayMs?: number;
  dlqTopic?: string;
  onError?: (err: Error, msg: KafkaMessageContext) => void;
}

export interface ConsumerHandle {
  disconnect: () => Promise<void>;
}

/**
 * Ensures Kafka topics exist with 3 partitions and RF=1 (matching Go common/broker/kafka.go:102-133).
 */
export async function ensureTopics(
  brokers: string[],
  topics: ReadonlyArray<string>,
  numPartitions = 3,
  replicationFactor = 1,
): Promise<void> {
  const kafka = new KafkaJS.Kafka({
    'bootstrap.servers': brokers.join(','),
  });
  const admin = kafka.admin();
  await admin.connect();
  try {
    await admin.createTopics({
      topics: topics.map((topic) => ({
        topic,
        numPartitions,
        replicationFactor,
      })),
    });
  } finally {
    await admin.disconnect();
  }
}

/**
 * Creates a Kafka producer that automatically injects W3C traceparent headers.
 * // Go: common/broker/kafka.go:28-49 | Inventory: F49
 */
export async function createProducer(brokers: string[]): Promise<ProducerHandle> {
  const kafka = new KafkaJS.Kafka({
    'bootstrap.servers': brokers.join(','),
  });
  const producer = kafka.producer();
  await producer.connect();

  return {
    publish: async (topic, key, value, headers = {}) => {
      const serialized = typeof value === 'string' ? value : JSON.stringify(value);
      const mergedHeaders = injectTraceHeaders({ ...headers });
      await producer.send({
        topic,
        messages: [
          {
            key,
            value: serialized,
            headers: mergedHeaders,
          },
        ],
      });
    },
    disconnect: async () => {
      await producer.disconnect();
    },
  };
}

export function normalizeHeaders(
  raw: Record<string, string | Buffer | Array<string | Buffer> | undefined> | undefined,
): Record<string, string> {
  const out: Record<string, string> = {};
  if (!raw) return out;
  for (const [k, v] of Object.entries(raw)) {
    if (v === undefined) continue;
    if (Array.isArray(v)) {
      const first = v[0];
      if (first !== undefined) {
        out[k] = Buffer.isBuffer(first) ? first.toString('utf8') : first;
      }
    } else {
      out[k] = Buffer.isBuffer(v) ? v.toString('utf8') : v;
    }
  }
  return out;
}

export function parseRetryCount(headers: Record<string, string>): number {
  const raw = headers[RETRY_HEADER];
  if (!raw) return 0;
  const parsed = Number.parseInt(raw, 10);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : 0;
}

/**
 * Creates a Kafka consumer with `enable.auto.commit=false`, `auto.offset.reset=earliest`,
 * commit-after-process semantics, W3C trace extraction, and x-retry-count / dlq.main handling.
 * // Go: common/broker/kafka.go:72-99, 136-174 | Inventory: F42-F46
 */
export async function createConsumer(options: ConsumerOptions): Promise<ConsumerHandle> {
  const kafka = new KafkaJS.Kafka({
    'bootstrap.servers': options.brokers.join(','),
  });
  const consumer = kafka.consumer({
    'group.id': options.groupId,
    'auto.offset.reset': 'earliest',
    'enable.auto.commit': false,
  });
  const dlqProducer = kafka.producer();
  await Promise.all([consumer.connect(), dlqProducer.connect()]);
  await consumer.subscribe({ topics: options.topics });

  const maxRetries = options.maxRetries ?? DEFAULT_MAX_RETRIES;
  const retryBaseDelayMs = options.retryBaseDelayMs ?? 1000;
  const dlqTopic = options.dlqTopic ?? DLQ_TOPIC;

  void consumer.run({
    eachMessage: async ({ topic, partition, message }) => {
      const headers = normalizeHeaders(message.headers);
      const msgCtx: KafkaMessageContext = {
        topic,
        partition,
        offset: message.offset,
        key: message.key ? message.key.toString('utf8') : null,
        value: message.value ? message.value.toString('utf8') : '',
        headers,
      };

      const extractedCtx = extractTraceContext(headers);
      try {
        await context.with(extractedCtx, () => options.handler(msgCtx));
      } catch (err: unknown) {
        const error = err instanceof Error ? err : new Error(String(err));
        options.onError?.(error, msgCtx);

        const retryCount = parseRetryCount(headers);
        if (retryCount >= maxRetries) {
          await dlqProducer.send({
            topic: dlqTopic,
            messages: [
              {
                key: msgCtx.key,
                value: msgCtx.value,
                headers,
              },
            ],
          });
        } else {
          const nextRetry = retryCount + 1;
          await new Promise((r) => setTimeout(r, nextRetry * retryBaseDelayMs));
          await dlqProducer.send({
            topic,
            messages: [
              {
                key: msgCtx.key,
                value: msgCtx.value,
                headers: {
                  ...headers,
                  [RETRY_HEADER]: String(nextRetry),
                },
              },
            ],
          });
        }
      }

      await consumer.commitOffsets([
        {
          topic,
          partition,
          offset: (Number(message.offset) + 1).toString(),
        },
      ]);
    },
  });

  return {
    disconnect: async () => {
      await consumer.disconnect();
      await dlqProducer.disconnect();
    },
  };
}
