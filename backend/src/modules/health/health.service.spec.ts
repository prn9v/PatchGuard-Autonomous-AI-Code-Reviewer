import { Logger, ServiceUnavailableException } from '@nestjs/common';
import type { PrismaService } from '../../prisma/prisma.service';
import type { RedisService } from '../../redis/redis.service';
import type { QueueMonitor } from '../monitoring/queue-monitor.service';
import { HealthService } from './health.service';

describe('HealthService', () => {
  const up = { ping: () => Promise.resolve() };
  const down = { ping: () => Promise.reject(new Error('refused')) };
  const service = (database: object, redis: object, workers = 1) =>
    new HealthService(database as PrismaService, redis as RedisService, {
      read: () => Promise.resolve([{ name: 'ai-reviews', workers }]),
    } as QueueMonitor);

  beforeEach(() => jest.spyOn(Logger.prototype, 'warn').mockImplementation());

  it('is ok when both services answer', async () => {
    await expect(service(up, up).check()).resolves.toEqual({
      status: 'ok',
      checks: { database: 'up', redis: 'up', workers: 'up' },
    });
  });

  it('stays available without workers, but says so', async () => {
    await expect(service(up, up, 0).check()).resolves.toMatchObject({ status: 'degraded', checks: { workers: 'down' } });
  });

  it('says which service is down', async () => {
    const error = await service(up, down).check().catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ServiceUnavailableException);
    expect((error as ServiceUnavailableException).getResponse()).toMatchObject({
      details: { checks: { database: 'up', redis: 'down' } },
    });
  });
});
