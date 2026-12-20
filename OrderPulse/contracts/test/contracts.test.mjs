import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { TOPIC_SCHEMAS } from '../events/schemas.mjs';

const __dirname = dirname(fileURLToPath(import.meta.url));
const CONTRACTS_ROOT = resolve(__dirname, '..');
const ORIGINAL_PROTO = resolve(CONTRACTS_ROOT, '..', '..', 'ORIGINAL_PROJECT', 'Order-Management-service---go-Microservices', 'common', 'api', 'oms.proto');
const SAMPLE_MESSAGES = resolve(CONTRACTS_ROOT, '..', 'baseline', 'kafka', 'sample-messages.txt');

test('oms.proto matches frozen SHA-256 and original Go proto byte-for-byte', () => {
  const frozenBytes = readFileSync(resolve(CONTRACTS_ROOT, 'proto', 'oms.proto'));
  const originalBytes = readFileSync(ORIGINAL_PROTO);
  assert.equal(Buffer.compare(frozenBytes, originalBytes), 0, 'oms.proto must match ORIGINAL_PROJECT byte-for-byte');

  const expectedHash = readFileSync(resolve(CONTRACTS_ROOT, 'proto', 'oms.proto.sha256'), 'utf8').trim();
  const actualHash = createHash('sha256').update(frozenBytes).digest('hex');
  assert.equal(actualHash, expectedHash, 'oms.proto SHA-256 checksum mismatch');
});

test('all recorded Kafka baseline messages validate against frozen Zod schemas', () => {
  const raw = readFileSync(SAMPLE_MESSAGES, 'utf8');
  let currentTopic = null;
  let validatedCount = 0;

  for (const line of raw.split(/\r?\n/)) {
    const topicMatch = line.match(/^=== TOPIC: (.+) ===$/);
    if (topicMatch) {
      currentTopic = topicMatch[1];
      continue;
    }
    if (!currentTopic || !line.includes(' | ')) continue;
    const parts = line.split(' | ');
    if (parts.length < 3) continue;
    const payload = JSON.parse(parts.slice(2).join(' | '));
    const schema = TOPIC_SCHEMAS[currentTopic];
    assert.ok(schema, `Missing Zod schema for topic ${currentTopic}`);
    const parsed = schema.safeParse(payload);
    assert.equal(parsed.success, true, `Schema validation failed for ${currentTopic}: ${parsed.success ? '' : parsed.error.message}`);
    validatedCount++;
  }

  assert.ok(validatedCount >= 6, `Expected at least 6 recorded Kafka messages, got ${validatedCount}`);
});
