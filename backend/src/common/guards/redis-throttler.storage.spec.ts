import type { AppConfig } from '../../config/configuration';
import type { RedisService } from '../../redis/redis.service';
import { RedisThrottlerStorage } from './redis-throttler.storage';

describe('RedisThrottlerStorage', () => {
  const create = (client: object) => new RedisThrottlerStorage({ client } as RedisService, { queuePrefix: 'test' } as AppConfig);

  it('blocks above the limit until the window ends', async () => {
    let hits = 0;
    const storage = create({ status: 'ready', eval: () => Promise.resolve([++hits, 4_200]) });
    const count = () => storage.increment('client', 60_000, 2, 0, 'default');
    expect(await count()).toEqual({ totalHits: 1, timeToExpire: 5, isBlocked: false, timeToBlockExpire: 0 });
    await count();
    expect(await count()).toEqual({ totalHits: 3, timeToExpire: 5, isBlocked: true, timeToBlockExpire: 5 });
  });

  it.each([
    ['away', { status: 'reconnecting' }],
    ['failing', { status: 'ready', eval: () => Promise.reject(new Error('refused')) }],
  ])('still limits while Redis is %s', async (_name, client) => {
    const storage = create(client);
    const blocked: boolean[] = [];
    for (let i = 0; i < 3; i += 1) blocked.push((await storage.increment('client', 60_000, 2, 0, 'default')).isBlocked);
    expect(blocked).toEqual([false, false, true]);
  });
});
