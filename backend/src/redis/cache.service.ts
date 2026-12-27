import { Inject, Injectable, Logger } from '@nestjs/common';
import type { AppConfig } from '../config/configuration';
import { APP_CONFIG } from '../shared/constants/injection-tokens';
import { errorMessage } from '../shared/utils/errors';
import { withTimeout } from '../shared/utils/with-timeout';
import { RedisService } from './redis.service';

const TIMEOUT_MS = 500;

/** Keeps the results of expensive reads for a short time. Without Redis every read goes to the database. */
@Injectable()
export class CacheService {
  private readonly logger = new Logger(CacheService.name);
  private readonly prefix: string;
  /** Requests for the same key share one read. */
  private readonly loading = new Map<string, Promise<unknown>>();

  constructor(
    private readonly redis: RedisService,
    @Inject(APP_CONFIG) config: AppConfig,
  ) {
    this.prefix = `${config.queuePrefix}:cache:`;
  }

  /** `key` has to name everything that the result depends on, also who may see it. The value has to survive JSON. */
  async remember<T>(key: string, ttlSeconds: number, load: () => Promise<T>): Promise<T> {
    const running = this.loading.get(key);
    if (running) return running as Promise<T>;
    const reading = this.read(key, ttlSeconds, load).finally(() => this.loading.delete(key));
    this.loading.set(key, reading);
    return reading;
  }

  private async read<T>(key: string, ttlSeconds: number, load: () => Promise<T>): Promise<T> {
    const cached = await this.attempt(() => this.redis.client.get(this.prefix + key));
    if (cached) return JSON.parse(cached) as T;
    const value = await load();
    await this.attempt(() => this.redis.client.set(this.prefix + key, JSON.stringify(value), 'EX', ttlSeconds));
    return value;
  }

  private async attempt<T>(run: () => Promise<T>): Promise<T | null> {
    if (this.redis.client.status !== 'ready') return null;
    try {
      return await withTimeout(run(), TIMEOUT_MS, 'The cache');
    } catch (error) {
      this.logger.warn(`Continuing without the cache: ${errorMessage(error)}`);
      return null;
    }
  }
}
