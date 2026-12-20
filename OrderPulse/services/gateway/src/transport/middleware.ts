import * as grpc from '@grpc/grpc-js';
import { verifyToken } from '@stratum/auth';
import type { NextFunction, Request, Response } from 'express';

export interface AuthLocals {
  customerID: string;
  role: string;
}

export function getAuthLocals(res: Response): AuthLocals {
  return res.locals as AuthLocals;
}

// Go: gateway/main.go:140-149 | Inventory: F01
export function createGlobalRateLimiter(options?: {
  refillPerSecond?: number;
  burst?: number;
}): (req: Request, res: Response, next: NextFunction) => void {
  const refillPerSecond = options?.refillPerSecond ?? 5;
  const burst = options?.burst ?? 10;
  let tokens = burst;
  let lastRefillMs = Date.now();

  return (_req: Request, res: Response, next: NextFunction): void => {
    const now = Date.now();
    const elapsedSec = (now - lastRefillMs) / 1000;
    lastRefillMs = now;
    tokens = Math.min(burst, tokens + elapsedSec * refillPerSecond);

    if (tokens < 1) {
      res.status(429).json({ error: 'Too many requests' });
      return;
    }

    tokens -= 1;
    next();
  };
}

// Go: gateway/http_handler.go:68-92 | Inventory: F02
export function createAuthMiddleware(jwtSecret: string) {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    const authHeader = req.header('Authorization');
    if (!authHeader) {
      res.status(401).json({ error: 'Authorization header required' });
      return;
    }

    const parts = authHeader.split(' ');
    if (parts.length !== 2 || parts[0] !== 'Bearer' || !parts[1]) {
      res.status(401).json({ error: 'Invalid authorization format' });
      return;
    }

    try {
      const claims = await verifyToken(parts[1], jwtSecret, 'access');
      res.locals.customerID = claims.customer_id;
      res.locals.role = claims.role;
      next();
    } catch {
      res.status(401).json({ error: 'Invalid or expired token' });
    }
  };
}

// Go: gateway/http_handler.go:94-103 | Inventory: F03
export function adminAuthMiddleware(_req: Request, res: Response, next: NextFunction): void {
  if (res.locals.role !== 'admin') {
    res.status(403).json({ error: 'Admin access required' });
    return;
  }
  next();
}

// Go: gateway/http_handler.go:54-66 | Inventory: F12-F27
export function writeGrpcError(res: Response, err: unknown): void {
  const svcErr = err as { code?: number; details?: string; message?: string };
  const message = svcErr.details || svcErr.message || 'internal error';
  switch (svcErr.code) {
    case grpc.status.INVALID_ARGUMENT:
    case grpc.status.FAILED_PRECONDITION:
      res.status(400).json({ error: message });
      return;
    case grpc.status.NOT_FOUND:
      res.status(404).json({ error: message });
      return;
    case grpc.status.UNAUTHENTICATED:
      res.status(401).json({ error: message });
      return;
    default:
      res.status(500).json({ error: message });
  }
}
