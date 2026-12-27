import { createHash, timingSafeEqual } from 'node:crypto';
import express, { type ErrorRequestHandler, type Express, type RequestHandler } from 'express';
import { z } from 'zod';
import { runRequestSchema } from './contract';
import { errorMessage, log } from './log';
import type { RunRegistry } from './run-registry';

interface ServerOptions {
  token: string;
  maxArchiveBytes: number;
  /** Rejects when Docker cannot be reached. */
  ping: () => Promise<unknown>;
}

/** The internal interface. It accepts file names and an archive, never a command. */
export function createServer(runs: RunRegistry, { token, maxArchiveBytes, ping }: ServerOptions): Express {
  const app = express();
  app.disable('x-powered-by');

  app.get('/health', async (_request, response) => {
    const healthy = await ping().then(
      () => true,
      () => false,
    );
    response.status(healthy ? 200 : 503).json({ status: healthy ? 'ok' : 'docker unavailable' });
  });

  app.use(authenticate(token));
  app.post('/v1/runs', express.json({ limit: '1mb' }), (request, response) => {
    const parsed = runRequestSchema.safeParse(request.body);
    if (!parsed.success) return void response.status(400).json({ error: z.prettifyError(parsed.error).slice(0, 1_000) });
    if (!runs.create(parsed.data)) return void response.status(409).json({ error: 'The run exists already, or there are too many runs' });
    response.status(201).json(runs.view(parsed.data.id));
  });
  app.put('/v1/runs/:id/source', express.raw({ type: 'application/gzip', limit: maxArchiveBytes }), (request, response) => {
    const { id } = request.params;
    if (!Buffer.isBuffer(request.body)) return void response.status(415).json({ error: 'Send the source as application/gzip' });
    if (!runs.start(id, request.body)) return void response.status(409).json({ error: 'The run does not wait for a source' });
    response.status(202).json(runs.view(id));
  });
  app.get('/v1/runs/:id', (request, response) => {
    const view = runs.view(request.params.id);
    if (view) response.json(view);
    else response.status(404).json({ error: 'Unknown run' });
  });
  app.delete('/v1/runs/:id', (request, response) => {
    runs.remove(request.params.id);
    response.status(204).end();
  });

  const onError: ErrorRequestHandler = (error: { status?: number }, _request, response, next) => {
    if (response.headersSent) return next(error);
    const status = typeof error.status === 'number' && error.status < 500 ? error.status : 500;
    if (status === 500) log('error', 'request_failed', { reason: errorMessage(error) });
    response.status(status).json({ error: status === 413 ? 'The source is too large' : 'The request could not be processed' });
  };
  app.use(onError);
  return app;
}

function authenticate(token: string): RequestHandler {
  const digest = (value: string) => createHash('sha256').update(value).digest();
  const expected = digest(`Bearer ${token}`);
  return (request, response, next) => {
    if (timingSafeEqual(digest(request.headers.authorization ?? ''), expected)) next();
    else response.status(401).json({ error: 'Unauthorized' });
  };
}
