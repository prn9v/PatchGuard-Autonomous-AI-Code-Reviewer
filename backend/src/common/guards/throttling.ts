import type { ExecutionContext } from '@nestjs/common';
import type { ThrottlerModuleOptions } from '@nestjs/throttler';
import type { Request } from 'express';

const MINUTE_MS = 60_000;
const LOGIN_PATH = '/api/auth/login';

function loginEmail(request: Request): string | undefined {
  if (request.path !== LOGIN_PATH) return undefined;
  const body = request.body as { email?: unknown } | undefined;
  return typeof body?.email === 'string' ? body.email.trim().toLowerCase() : undefined;
}

/**
 * `default` counts requests per client address. That address can be forged when
 * no trusted load balancer sets it, so `account` also limits password guesses
 * per email, wherever they come from.
 */
export const THROTTLERS: ThrottlerModuleOptions = [
  { name: 'default', ttl: MINUTE_MS, limit: 300 },
  {
    name: 'account',
    ttl: MINUTE_MS,
    limit: 10,
    skipIf: (context: ExecutionContext) =>
      loginEmail(context.switchToHttp().getRequest<Request>()) === undefined,
    getTracker: (request) => `email:${loginEmail(request as Request) ?? ''}`,
  },
];
