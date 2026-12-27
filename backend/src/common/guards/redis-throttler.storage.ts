import { Inject, Injectable } from '@nestjs/common';
import { type ThrottlerStorage, ThrottlerStorageService } from '@nestjs/throttler';
import type { AppConfig } from '../../config/configuration';
import { RedisService } from '../../redis/redis.service';
import { APP_CONFIG } from '../../shared/constants/injection-tokens';
import { withTimeout } from '../../shared/utils/with-timeout';

const TIMEOUT_MS = 500;
/** Counts and starts the window in one step, so that a crash cannot leave a counter without an end. */
const COUNT = `
local hits = redis.call('INCR', KEYS[1])
if hits == 1 then redis.call('PEXPIRE', KEYS[1], ARGV[1]) end
return { hits, redis.call('PTTL', KEYS[1]) }`;

type Record = Awaited<ReturnType<ThrottlerStorage['increment']>>;

/** Shares the rate limits between all API processes. Each process counts for itself while Redis is away. */
@Injectable()
export class RedisThrottlerStorage implements ThrottlerStorage {
  private readonly local = new ThrottlerStorageService();
  private readonly prefix: string;

  constructor(
    private readonly redis: RedisService,
    @Inject(APP_CONFIG) config: AppConfig,
  ) {
    this.prefix = `${config.queuePrefix}:throttle:`;
  }

  async increment(key: string, ttl: number, limit: number, blockDuration: number, name: string): Promise<Record> {
    if (this.redis.client.status !== 'ready') return this.local.increment(key, ttl, limit, blockDuration, name);
    try {
      const count = this.redis.client.eval(COUNT, 1, `${this.prefix}${name}:${key}`, ttl) as Promise<[number, number]>;
      const [totalHits, remaining] = await withTimeout(count, TIMEOUT_MS, 'Counting requests');
      const timeToExpire = Math.ceil(remaining / 1_000);
      const isBlocked = totalHits > limit;
      return { totalHits, timeToExpire, isBlocked, timeToBlockExpire: isBlocked ? timeToExpire : 0 };
    } catch {
      return this.local.increment(key, ttl, limit, blockDuration, name);
    }
  }
}
