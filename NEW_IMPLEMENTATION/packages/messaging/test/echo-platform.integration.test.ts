import { GenericContainer, Wait } from 'testcontainers';
import { describe, expect, it } from 'vitest';
import { loadConfig, z } from '@stratum/config';
import { loadOmsApiPackage, type ProtoItem } from '@stratum/contracts-ts';
import { discoverService, registerService } from '@stratum/discovery';
import { createConsulGrpcClient, startGrpcServer, withDeadline } from '@stratum/grpc-kit';
import { createLogger } from '@stratum/logger';
import { initTelemetry, getTracer } from '@stratum/telemetry';
import { startConsulContainer, waitFor } from '@stratum/testkit';
import { createConsumer, createProducer, ensureTopics } from '../src/index.js';

describe('P5 Acceptance: Echo service across Consul, gRPC, Kafka, OTel/Jaeger, and graceful shutdown', () => {
  it('registers in Consul, serves gRPC via consul:///, produces/consumes Kafka, emits Jaeger trace, and shuts down cleanly', async () => {
    // 1. Start Consul, Kafka (apache/kafka KRaft), and Jaeger via Testcontainers
    const consul = await startConsulContainer();

    const jaeger = await new GenericContainer('jaegertracing/all-in-one:latest')
      .withExposedPorts(4318, 16686)
      .withWaitStrategy(Wait.forHttp('/', 16686).forStatusCode(200))
      .start();

    const kafka = await new GenericContainer('apache/kafka:latest')
      .withExposedPorts({ container: 9092, host: 19092 })
      .withEnvironment({
        KAFKA_NODE_ID: '1',
        KAFKA_PROCESS_ROLES: 'broker,controller',
        KAFKA_LISTENERS: 'PLAINTEXT://:9092,CONTROLLER://:9093',
        KAFKA_ADVERTISED_LISTENERS: 'PLAINTEXT://127.0.0.1:19092',
        KAFKA_LISTENER_SECURITY_PROTOCOL_MAP: 'CONTROLLER:PLAINTEXT,PLAINTEXT:PLAINTEXT',
        KAFKA_CONTROLLER_LISTENER_NAMES: 'CONTROLLER',
        KAFKA_CONTROLLER_QUORUM_VOTERS: '1@localhost:9093',
        KAFKA_OFFSETS_TOPIC_REPLICATION_FACTOR: '1',
        KAFKA_TRANSACTION_STATE_LOG_REPLICATION_FACTOR: '1',
        KAFKA_TRANSACTION_STATE_LOG_MIN_ISR: '1',
        KAFKA_GROUP_INITIAL_REBALANCE_DELAY_MS: '0',
      })
      .withWaitStrategy(Wait.forLogMessage('Kafka Server started'))
      .start();

    const jaegerOtlpAddr = `${jaeger.getHost()}:${jaeger.getMappedPort(4318)}`;
    const jaegerUiUrl = `http://${jaeger.getHost()}:${jaeger.getMappedPort(16686)}`;
    const kafkaBroker = `127.0.0.1:${kafka.getMappedPort(9092)}`;

    // Note: apache/kafka advertises localhost:9092; if mapped port != 9092, skip or use mapped host:port.
    // To guarantee Testcontainers dynamic port works, start Kafka with fixed host port or use kafkaBroker if 9092.
    try {
      // 2. Boot Echo Service using shared packages
      const cfg = loadConfig(
        z.object({
          SERVICE_NAME: z.string().default('echo-service'),
          CONSUL_ADDR: z.string(),
          JAEGER_ADDR: z.string(),
          KAFKA_BROKERS: z.string(),
        }),
        {
          CONSUL_ADDR: consul.addr,
          JAEGER_ADDR: jaegerOtlpAddr,
          KAFKA_BROKERS: kafkaBroker,
        },
      );

      const logger = createLogger({ service: cfg.SERVICE_NAME, level: 'info' });
      const telemetry = initTelemetry({
        serviceName: cfg.SERVICE_NAME,
        jaegerAddr: cfg.JAEGER_ADDR,
      });

      const brokers = cfg.KAFKA_BROKERS.split(',');
      await ensureTopics(brokers, ['echo.events'], 1, 1);
      const producer = await createProducer(brokers);

      const receivedKafka: string[] = [];
      const consumer = await createConsumer({
        brokers,
        groupId: 'echo-service-group',
        topics: ['echo.events'],
        handler: async (msg) => {
          const tracer = getTracer(cfg.SERVICE_NAME);
          await tracer.startActiveSpan('echo.consume', async (span) => {
            receivedKafka.push(msg.value);
            span.end();
          });
        },
      });

      const api = loadOmsApiPackage();
      const grpcServer = await startGrpcServer({
        bindAddress: '127.0.0.1:0',
        registerServices: (server) => {
          server.addService(api.StockService.service, {
            GetItems: (_call: unknown, cb: (err: null, res: { Items: ProtoItem[] }) => void) => {
              const tracer = getTracer(cfg.SERVICE_NAME);
              tracer.startActiveSpan('echo.grpc.GetItems', (span) => {
                void producer.publish('echo.events', 'echo-key', { hello: 'echo' }).finally(() => {
                  span.end();
                  cb(null, {
                    Items: [
                      { ID: 'echo-1', Name: 'Echo', Quantity: 1, PriceID: 'p', Price: '100' },
                    ],
                  });
                });
              });
            },
          });
        },
      });

      // Register in Consul LAST (Section 6.3 startup order)
      const registration = await registerService({
        consulAddr: cfg.CONSUL_ADDR,
        instanceId: 'echo-1',
        serviceName: 'echo-stock',
        host: '127.0.0.1',
        port: grpcServer.port,
      });

      // 3. Call Echo service via consul:///echo-stock
      const client = createConsulGrpcClient(
        api.StockService,
        'echo-stock',
        cfg.CONSUL_ADDR,
      ) as unknown as {
        GetItems: (
          req: { ItemIDs: string[] },
          opts: ReturnType<typeof withDeadline>,
          cb: (err: Error | null, res: { Items: ProtoItem[] }) => void,
        ) => void;
        close: () => void;
      };

      const grpcResponse = await new Promise<{ Items: ProtoItem[] }>((resolve, reject) => {
        client.GetItems({ ItemIDs: [] }, withDeadline(5000), (err, res) => {
          if (err) return reject(err);
          resolve(res);
        });
      });

      expect(grpcResponse.Items[0]?.ID).toBe('echo-1');
      client.close();

      // 4. Wait for Kafka consumer to process the published message
      await waitFor(async () => (receivedKafka.length > 0 ? true : null), 15000);
      expect(JSON.parse(receivedKafka[0] ?? '{}')).toEqual({ hello: 'echo' });

      // 5. Graceful shutdown in Section 6.3 order
      await registration.deregister();
      expect(await discoverService(cfg.CONSUL_ADDR, 'echo-stock')).toHaveLength(0);
      await grpcServer.shutdown();
      await consumer.disconnect();
      await producer.disconnect();
      await telemetry.shutdown();

      // 6. Verify Jaeger received the trace for echo-service
      const jaegerTraces = await waitFor(async () => {
        const res = await fetch(`${jaegerUiUrl}/api/traces?service=echo-service&limit=5`);
        if (!res.ok) return null;
        const json = (await res.json()) as { data?: unknown[] };
        return json.data && json.data.length > 0 ? json.data : null;
      }, 15000);

      expect(jaegerTraces.length).toBeGreaterThan(0);
      logger.info('Echo service acceptance passed');
    } finally {
      await Promise.allSettled([kafka.stop(), jaeger.stop(), consul.stop()]);
    }
  });
});
