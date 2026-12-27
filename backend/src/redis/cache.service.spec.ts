import { Logger } from '@nestjs/common';
import type { AppConfig } from '../config/configuration';
import { CacheService } from './cache.service';
import type { RedisService } from './redis.service';

describe('CacheService', () => {
  const create = (overrides: object = {}) => {
    const stored = new Map<string, string>();
    const client = {
      status: 'ready',
      get: jest.fn((key: string) => Promise.resolve(stored.get(key) ?? null)),
      set: jest.fn((key: string, value: string) => Promise.resolve(stored.set(key, value))),
      ...overrides,
    };
    return { client, cache: new CacheService({ client } as unknown as RedisService, { queuePrefix: 'test' } as AppConfig) };
  };
  beforeEach(() => jest.spyOn(Logger.prototype, 'warn').mockImplementation());

  it('loads once and answers from Redis afterwards', async () => {
    const { cache, client } = create();
    const load = jest.fn().mockResolvedValue({ value: 1 });
    expect(await Promise.all([cache.remember('a', 30, load), cache.remember('a', 30, load)])).toEqual([{ value: 1 }, { value: 1 }]);
    expect(await cache.remember('a', 30, load)).toEqual({ value: 1 });
    expect(load).toHaveBeenCalledTimes(1);
    expect(client.set).toHaveBeenCalledWith('test:cache:a', '{"value":1}', 'EX', 30);
  });

  it.each([
    ['Redis is away', { status: 'reconnecting' }],
    ['Redis fails', { get: () => Promise.reject(new Error('refused')), set: () => Promise.reject(new Error('refused')) }],
  ])('goes to the database when %s', async (_name, overrides) => {
    const load = jest.fn().mockResolvedValue(1);
    const { cache } = create(overrides);
    expect([await cache.remember('a', 30, load), await cache.remember('a', 30, load)]).toEqual([1, 1]);
    expect(load).toHaveBeenCalledTimes(2);
  });

  it('does not keep errors', async () => {
    const { cache } = create();
    await expect(cache.remember('a', 30, () => Promise.reject(new Error('broken')))).rejects.toThrow('broken');
    expect(await cache.remember('a', 30, () => Promise.resolve(2))).toBe(2);
  });
});
