import { randomUUID } from 'node:crypto';
import { Logger } from '@nestjs/common';
import type { NextFunction, Request, Response } from 'express';
import { runInContext } from './request-context';

export const REQUEST_ID_HEADER = 'X-Request-Id';
/** Ids of clients end up in the logs, so they must not be able to write anything else there. */
const VALID_ID = /^[\w-]{8,64}$/;
const HEALTH_PATH = '/api/health';

const logger = new Logger('Http');

/** Gives every request an id, returns it to the client, and logs the outcome. Query strings can contain secrets and are left out. */
export function requestLogging(request: Request, response: Response, next: NextFunction): void {
  const sent = request.get(REQUEST_ID_HEADER);
  const requestId = sent && VALID_ID.test(sent) ? sent : randomUUID();
  const startedAt = performance.now();
  response.setHeader(REQUEST_ID_HEADER, requestId);
  runInContext({ requestId }, () => {
    const { method, path } = request;
    response.once('close', () => {
      if (path.startsWith(HEALTH_PATH) && response.statusCode < 500) return;
      const duration = Math.round(performance.now() - startedAt);
      const status = response.statusCode;
      runInContext({ requestId }, () =>
        logger[status >= 500 ? 'warn' : 'log']({ message: `${method} ${path} ${status} ${duration} ms`, method, path, status, duration }),
      );
    });
    next();
  });
}
