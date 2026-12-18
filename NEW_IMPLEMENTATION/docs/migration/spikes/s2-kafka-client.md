# Spike S2: Kafka Client (`@confluentinc/kafka-javascript` vs `kafkajs`)

## Verdict: **PASS — Choose `@confluentinc/kafka-javascript` (Decision D2)**

## Comparison
| Criterion | `@confluentinc/kafka-javascript` | `kafkajs` |
| --- | --- | --- |
| Latest version & release date | `1.11.1` (2026-12-03, actively maintained) | `2.2.4` (2023-02-27, unmaintained >3 years) |
| Node 24 compatibility | Clean, zero warnings, prebuilt native binaries worked on Windows Node v24.11.1 | Emits `TimeoutNegativeWarning: -1797593867299 is a negative number` on Node 24 |
| API ergonomics | Provides `KafkaJS` promisified API (`Kafka`, `producer`, `consumer`, `admin`) | Promisified API |
| Docker requirement | Native addon (`librdkafka`) → requires Debian slim (`node:24-slim`), not Alpine | Pure JS |

## What Was Tested
1. Created topic `spike.s2.confluent` (3 partitions, RF 1) via `KafkaJS.Kafka.admin()`.
2. Produced JSON message with key `spike-1` and headers (`traceparent`, `x-retry-count: 1`).
3. Consumed with `enable.auto.commit: false`, `auto.offset.reset: earliest`, verified key, payload, and header round-trip, and committed offset manually via `consumer.commitOffsets(...)` after processing. Observed `Local: Assign partitions` and `Local: Revoke partitions` rebalance events cleanly.
4. **Go Interoperability:** Produced a test `order.paid` event from Node `@confluentinc/kafka-javascript` to the live Kafka broker; the running Go `stock` container (`stock-service-group`) consumed it and logged `Stock decremented for order 999999`.

## Key Findings / Pitfalls for P5 (`packages/messaging`) & P6 (Docker)
- Dockerfiles in P6 **must** use glibc-based `node:24-slim` (not Alpine) because `@confluentinc/kafka-javascript` wraps `librdkafka`.
- **Fallback:** `kafkajs` (`2.2.4`) with `KAFKAJS_NO_PARTITIONER_WARNING=1` if a platform lacks `librdkafka` prebuilds.
