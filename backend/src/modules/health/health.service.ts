import { Injectable, Logger, ServiceUnavailableException } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { RedisService } from '../../redis/redis.service';
import { errorMessage } from '../../shared/utils/errors';
import { withTimeout } from '../../shared/utils/with-timeout';
import type { CheckStatus, HealthResponseDto } from './dto/health-response.dto';

const CHECK_TIMEOUT_MS = 2_000;

@Injectable()
export class HealthService {
  private readonly logger = new Logger(HealthService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly redis: RedisService,
  ) {}

  async check(): Promise<HealthResponseDto> {
    const [database, redis] = await Promise.all([
      this.probe('database', () => this.prisma.ping()),
      this.probe('redis', () => this.redis.ping()),
    ]);
    const checks = { database, redis };
    if (database === 'down' || redis === 'down') {
      throw new ServiceUnavailableException({
        message: 'A required service is unavailable',
        details: { checks },
      });
    }
    return { status: 'ok', checks };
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
