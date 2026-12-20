import {
  context,
  propagation,
  trace,
  type Context,
  type TextMapGetter,
  type TextMapSetter,
  type Tracer,
} from '@opentelemetry/api';
import { W3CTraceContextPropagator } from '@opentelemetry/core';
import { OTLPTraceExporter } from '@opentelemetry/exporter-trace-otlp-http';
import { NodeSDK } from '@opentelemetry/sdk-node';

export interface TelemetryOptions {
  serviceName: string;
  jaegerAddr?: string;
}

export interface TelemetryHandle {
  sdk: NodeSDK;
  shutdown: () => Promise<void>;
}

/**
 * Normalizes JAEGER_ADDR (Go uses host:port like "jaeger:4318" or full URL) into an OTLP HTTP traces URL.
 */
export function buildOtlpEndpoint(jaegerAddr: string): string {
  const trimmed = jaegerAddr.trim();
  if (trimmed.startsWith('http://') || trimmed.startsWith('https://')) {
    return trimmed.endsWith('/v1/traces') ? trimmed : `${trimmed.replace(/\/+$/, '')}/v1/traces`;
  }
  return `http://${trimmed}/v1/traces`;
}

/**
 * Initializes OpenTelemetry NodeSDK with W3C TraceContext propagation and OTLP HTTP export.
 * // Go: common/tracer.go:15-39 | Inventory: F49
 */
export function initTelemetry(options: TelemetryOptions): TelemetryHandle {
  propagation.setGlobalPropagator(new W3CTraceContextPropagator());

  const jaegerAddr = options.jaegerAddr ?? process.env['JAEGER_ADDR'] ?? 'localhost:4318';
  const traceExporter = new OTLPTraceExporter({
    url: buildOtlpEndpoint(jaegerAddr),
  });

  const sdk = new NodeSDK({
    serviceName: options.serviceName,
    traceExporter,
    textMapPropagator: new W3CTraceContextPropagator(),
  });

  sdk.start();

  return {
    sdk,
    shutdown: async () => {
      await sdk.shutdown();
    },
  };
}

export function getTracer(name: string): Tracer {
  return trace.getTracer(name);
}

const recordSetter: TextMapSetter<Record<string, string>> = {
  set(carrier, key, value) {
    carrier[key] = value;
  },
};

const recordGetter: TextMapGetter<Record<string, string | Buffer | undefined>> = {
  keys(carrier) {
    return Object.keys(carrier);
  },
  get(carrier, key) {
    const val = carrier[key];
    if (val === undefined) return undefined;
    return Buffer.isBuffer(val) ? val.toString('utf8') : val;
  },
};

/**
 * Injects active W3C traceparent/tracestate headers into a carrier (e.g. Kafka headers).
 * // Go: common/broker/kafka.go:208-212 | Inventory: F49
 */
export function injectTraceHeaders(
  carrier: Record<string, string> = {},
  ctx: Context = context.active(),
): Record<string, string> {
  propagation.inject(ctx, carrier, recordSetter);
  return carrier;
}

/**
 * Extracts W3C trace context from a carrier (e.g. Kafka message headers).
 * // Go: common/broker/kafka.go:214-218 | Inventory: F49
 */
export function extractTraceContext(
  carrier: Record<string, string | Buffer | undefined>,
  parentCtx: Context = context.active(),
): Context {
  return propagation.extract(parentCtx, carrier, recordGetter);
}

export { context, trace };
