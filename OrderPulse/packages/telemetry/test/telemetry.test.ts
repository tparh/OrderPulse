import { describe, expect, it } from 'vitest';
import { propagation } from '@opentelemetry/api';
import { W3CTraceContextPropagator } from '@opentelemetry/core';
import { buildOtlpEndpoint, extractTraceContext, injectTraceHeaders, trace } from '../src/index.js';

describe('@stratum/telemetry', () => {
  it('builds OTLP HTTP endpoint from host:port or URL', () => {
    expect(buildOtlpEndpoint('jaeger:4318')).toBe('http://jaeger:4318/v1/traces');
    expect(buildOtlpEndpoint('http://localhost:4318')).toBe('http://localhost:4318/v1/traces');
    expect(buildOtlpEndpoint('http://localhost:4318/v1/traces')).toBe(
      'http://localhost:4318/v1/traces',
    );
  });

  it('extracts and injects W3C traceparent headers', () => {
    propagation.setGlobalPropagator(new W3CTraceContextPropagator());
    const traceparent = '00-8821c10f2f56282270fadd360c1d2b5c-81906916336a787b-01';
    const ctx = extractTraceContext({ traceparent: Buffer.from(traceparent, 'utf8') });
    const spanCtx = trace.getSpanContext(ctx);
    expect(spanCtx?.traceId).toBe('8821c10f2f56282270fadd360c1d2b5c');
    expect(spanCtx?.spanId).toBe('81906916336a787b');

    const out = injectTraceHeaders({}, ctx);
    expect(out['traceparent']).toBe(traceparent);
  });
});
