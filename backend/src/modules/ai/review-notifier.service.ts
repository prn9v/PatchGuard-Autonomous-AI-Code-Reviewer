import { Inject, Injectable, Logger, OnModuleDestroy } from '@nestjs/common';
import type Redis from 'ioredis';
import { filter, map, type Observable, Subject } from 'rxjs';
import type { AppConfig } from '../../config/configuration';
import { RedisService } from '../../redis/redis.service';
import { APP_CONFIG } from '../../shared/constants/injection-tokens';
import { errorMessage } from '../../shared/utils/errors';

/**
 * Tells open streams, also those of other API processes, that a review has new
 * events. The message carries only the review id; the events are in PostgreSQL.
 */
@Injectable()
export class ReviewNotifier implements OnModuleDestroy {
  private readonly logger = new Logger(ReviewNotifier.name);
  private readonly channel: string;
  private readonly changed = new Subject<string>();
  private subscriber?: Redis;
  private readonly stopped = new Subject<void>();
  /** Fires when this process shuts down, so that open streams end and clients reconnect elsewhere. */
  readonly closed: Observable<void> = this.stopped;

  constructor(
    private readonly redis: RedisService,
    @Inject(APP_CONFIG) config: AppConfig,
  ) {
    this.channel = `${config.queuePrefix}:review-events`;
  }

  /** Never fails: streams also look for new events on a timer. */
  async notify(reviewId: string): Promise<void> {
    try {
      await this.redis.client.publish(this.channel, reviewId);
    } catch (error) {
      this.logger.debug(`Could not announce review events: ${errorMessage(error)}`);
    }
  }

  changesOf(reviewId: string): Observable<void> {
    this.connect();
    return this.changed.pipe(
      filter((id) => id === reviewId),
      map(() => undefined),
    );
  }

  onModuleDestroy(): void {
    this.stopped.next();
    this.changed.complete();
    this.subscriber?.disconnect();
  }

  private connect(): void {
    if (this.subscriber) return;
    this.subscriber = this.redis.client.duplicate({ maxRetriesPerRequest: null });
    this.subscriber.on('error', (error) => this.logger.warn(`Redis error: ${error.message}`));
    this.subscriber.on('message', (_channel: string, reviewId: string) => this.changed.next(reviewId));
    this.subscriber
      .subscribe(this.channel)
      .catch((error: unknown) => this.logger.warn(`Could not follow review events: ${errorMessage(error)}`));
  }
}
