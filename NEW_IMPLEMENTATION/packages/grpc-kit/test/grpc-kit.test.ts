import * as grpc from '@grpc/grpc-js';
import { describe, expect, it } from 'vitest';
import { grpcStatusToHttpStatus, withDeadline } from '../src/index.js';

describe('@stratum/grpc-kit', () => {
  it('maps gRPC status codes to HTTP status codes', () => {
    expect(grpcStatusToHttpStatus(grpc.status.INVALID_ARGUMENT)).toBe(400);
    expect(grpcStatusToHttpStatus(grpc.status.FAILED_PRECONDITION)).toBe(400);
    expect(grpcStatusToHttpStatus(grpc.status.NOT_FOUND)).toBe(404);
    expect(grpcStatusToHttpStatus(grpc.status.UNAVAILABLE)).toBe(503);
    expect(grpcStatusToHttpStatus(grpc.status.INTERNAL)).toBe(500);
  });

  it('creates CallOptions with an explicit future deadline', () => {
    const before = Date.now();
    const opts = withDeadline(3000);
    expect(typeof opts.deadline).toBe('number');
    expect((opts.deadline as number) >= before + 2900).toBe(true);
  });
});
