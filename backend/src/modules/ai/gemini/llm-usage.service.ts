import { Inject, Injectable, Logger } from '@nestjs/common';
import { LLMProvider } from '@prisma/client';
import type { AppConfig } from '../../../config/configuration';
import { PrismaService } from '../../../prisma/prisma.service';
import { APP_CONFIG } from '../../../shared/constants/injection-tokens';
import { errorMessage } from '../../../shared/utils/errors';
import { estimateCost } from './pricing';
import type { GeminiCall } from './token-meter';

type Origin = ({ reviewRunId: string } | { evaluationRunId: string }) & { agentName: string };

/** Keeps the cost record of every answered Gemini request. */
@Injectable()
export class LlmUsageService {
  private readonly logger = new Logger(LlmUsageService.name);

  constructor(
    private readonly prisma: PrismaService,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  costOf(calls: GeminiCall[]): number | null {
    let total = 0;
    for (const call of calls) {
      const cost = estimateCost(call, this.config.gemini);
      if (cost === null) return null;
      total += cost;
    }
    return total;
  }

  /**
   * Independent of the step that made the requests, because a cancelled step
   * was paid for as well. A failure here never fails the review.
   */
  async record(calls: GeminiCall[], origin: Origin): Promise<void> {
    if (calls.length === 0) return;
    try {
      await this.prisma.lLMUsageLog.createMany({
        data: calls.map(({ inputTokens, outputTokens, executionTime }) => ({
          ...origin,
          provider: LLMProvider.GEMINI,
          model: this.config.gemini.model ?? 'unknown',
          inputTokens,
          outputTokens,
          estimatedCost: estimateCost({ inputTokens, outputTokens }, this.config.gemini),
          executionTime: Math.round(executionTime),
        })),
      });
    } catch (error) {
      this.logger.warn(`Could not record ${calls.length} Gemini requests: ${errorMessage(error)}`);
    }
  }
}
