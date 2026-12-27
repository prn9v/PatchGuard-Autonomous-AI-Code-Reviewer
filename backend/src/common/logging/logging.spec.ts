import { EventEmitter } from 'node:events';
import type { Job } from 'bullmq';
import type { Request, Response } from 'express';
import { LogFormat } from '../../config/validation';
import { AppLogger } from './app-logger';
import { currentContext, runInContext, runJobInContext, traceData } from './request-context';
import { requestLogging } from './request-logging';

describe('AppLogger', () => {
  const lines = (format: LogFormat, write: (logger: AppLogger) => void): string[] => {
    const output: string[] = [];
    const spy = jest.spyOn(process.stdout, 'write').mockImplementation((text) => output.push(String(text)) > 0);
    write(new AppLogger(format));
    spy.mockRestore();
    return output;
  };

  it('writes one JSON object per line with the ids of the request and the job', () => {
    const [line] = lines(LogFormat.Json, (logger) =>
      runInContext({ requestId: 'request-1', jobId: '7', queue: 'ai-reviews' }, () => logger.log('Started', 'Reviews')),
    );
    expect(line!.split('\n')).toHaveLength(2);
    expect(JSON.parse(line!)).toMatchObject({ level: 'log', message: 'Started', context: 'Reviews', requestId: 'request-1', jobId: '7', queue: 'ai-reviews' });
  });

  it('turns structured messages into fields', () => {
    const write = (logger: AppLogger) => logger.log({ message: 'GET /x 200', status: 200 }, 'Http');
    expect(JSON.parse(lines(LogFormat.Json, write)[0]!)).toMatchObject({ message: 'GET /x 200', status: 200, context: 'Http' });
    expect(lines(LogFormat.Text, write)[0]).toMatch(/\[Http\] GET \/x 200/);
  });
});

describe('request context', () => {
  it('follows a request into its jobs', async () => {
    const data = runInContext({ requestId: 'request-1' }, () => traceData());
    const seen = await runJobInContext({ id: '7', queueName: 'ai-reviews', data } as Job, async () => {
      await Promise.resolve();
      return currentContext();
    });
    expect(seen).toEqual({ requestId: 'request-1', jobId: '7', queue: 'ai-reviews' });
    expect(traceData()).toEqual({});
  });
});

describe('requestLogging', () => {
  const handle = (id?: string) => {
    const response = Object.assign(new EventEmitter(), { statusCode: 200, setHeader: jest.fn() });
    let inside: string | undefined;
    requestLogging({ get: () => id, method: 'GET', path: '/x' } as unknown as Request, response as unknown as Response, () => {
      inside = currentContext()?.requestId;
    });
    expect(response.setHeader).toHaveBeenCalledWith('X-Request-Id', inside);
    return inside!;
  };

  it('keeps a valid id, and replaces one that could forge log entries', () => {
    expect(handle('abc-12345')).toBe('abc-12345');
    for (const bad of [undefined, 'short', 'x'.repeat(65), 'abc12345\n{"level":"error"}']) {
      expect(handle(bad)).toMatch(/^[0-9a-f-]{36}$/);
    }
  });
});
