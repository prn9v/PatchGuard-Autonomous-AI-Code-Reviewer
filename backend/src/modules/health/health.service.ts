import { Injectable, Logger, ServiceUnavailableException } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { RedisService } from '../../redis/redis.service';
import { errorMessage } from '../../shared/utils/errors';
import { withTimeout } from '../../shared/utils/with-timeout';
import { QueueMonitor } from '../monitoring/queue-monitor.service';
import type { CheckStatus, HealthResponseDto } from './dto/health-response.dto';

const CHECK_TIMEOUT_MS = 2_000;

@Injectable()
export class HealthService {
  private readonly logger = new Logger(HealthService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly redis: RedisService,
    private readonly queues: QueueMonitor,
  ) {}

  async check(): Promise<HealthResponseDto> {
    const [database, redis, workers] = await Promise.all([
      this.probe('database', () => this.prisma.ping()),
      this.probe('redis', () => this.redis.ping()),
      this.probe('workers', () => this.findWorkers()),
    ]);
    const checks = { database, redis, workers };
    if (database === 'down' || redis === 'down') {
      throw new ServiceUnavailableException({
        message: 'A required service is unavailable',
        details: { checks },
      });
    }
    return { status: workers === 'up' ? 'ok' : 'degraded', checks };
  }

  private async findWorkers(): Promise<void> {
    const idle = (await this.queues.read()).filter(({ workers }) => workers === 0).map(({ name }) => name);
    if (idle.length > 0) throw new Error(`no worker for ${idle.join(', ')}`);
  }

  private async probe(name: string, run: () => Promise<void>): Promise<CheckStatus> {
    try {
      await withTimeout(run(), CHECK_TIMEOUT_MS, name);
      return 'up';
    } catch (error) {
      this.logger.warn(`Health check "${name}" failed: ${errorMessage(error)}`);
      return 'down';
    }
  }
}
