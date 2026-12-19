import * as grpc from '@grpc/grpc-js';
import { registerConsulGrpcResolver } from '@stratum/discovery';

export interface StartGrpcServerOptions {
  bindAddress: string;
  registerServices: (server: grpc.Server) => void;
}

export interface GrpcServerHandle {
  server: grpc.Server;
  port: number;
  shutdown: () => Promise<void>;
}

/**
 * Binds and starts an insecure gRPC server with graceful `tryShutdown` support.
 */
export async function startGrpcServer(options: StartGrpcServerOptions): Promise<GrpcServerHandle> {
  const server = new grpc.Server();
  options.registerServices(server);

  const normalizedAddr = options.bindAddress.startsWith(':')
    ? `0.0.0.0${options.bindAddress}`
    : options.bindAddress;

  const port = await new Promise<number>((resolve, reject) => {
    server.bindAsync(
      normalizedAddr,
      grpc.ServerCredentials.createInsecure(),
      (err, boundPort) => {
        if (err) return reject(err);
        resolve(boundPort);
      },
    );
  });

  return {
    server,
    port,
    shutdown: () =>
      new Promise<void>((resolve) => {
        server.tryShutdown((err) => {
          if (err) {
            server.forceShutdown();
          }
          resolve();
        });
      }),
  };
}

/**
 * Creates a gRPC client targeting a Consul service (`consul:///<serviceName>`) with `round_robin`.
 */
export function createConsulGrpcClient<TClient extends grpc.Client>(
  ClientConstructor: new (
    address: string,
    credentials: grpc.ChannelCredentials,
    options?: grpc.ClientOptions,
  ) => TClient,
  serviceName: string,
  consulAddr: string,
  extraOptions: grpc.ClientOptions = {},
): TClient {
  registerConsulGrpcResolver(consulAddr);
  return new ClientConstructor(`consul:///${serviceName}`, grpc.credentials.createInsecure(), {
    'grpc.service_config': JSON.stringify({
      loadBalancingConfig: [{ round_robin: {} }],
    }),
    ...extraOptions,
  });
}

/**
 * Builds gRPC CallOptions with an explicit deadline (default 5000ms).
 */
export function withDeadline(timeoutMs = 5000): grpc.CallOptions {
  return { deadline: Date.now() + timeoutMs };
}

/**
 * Maps gRPC status codes to HTTP status codes matching Go gateway's `handleGRPCError`.
 */
export function grpcStatusToHttpStatus(code: number): number {
  switch (code) {
    case grpc.status.INVALID_ARGUMENT:
    case grpc.status.FAILED_PRECONDITION:
      return 400;
    case grpc.status.UNAUTHENTICATED:
      return 401;
    case grpc.status.PERMISSION_DENIED:
      return 403;
    case grpc.status.NOT_FOUND:
      return 404;
    case grpc.status.ALREADY_EXISTS:
      return 409;
    case grpc.status.DEADLINE_EXCEEDED:
      return 504;
    case grpc.status.UNAVAILABLE:
      return 503;
    default:
      return 500;
  }
}

export { grpc };
