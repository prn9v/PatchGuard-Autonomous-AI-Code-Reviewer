import { BullModule } from '@nestjs/bullmq';
import { Module } from '@nestjs/common';
import { EVALUATION_QUEUE } from '../../shared/constants/evaluations';
import { AiModule } from '../ai/ai.module';
import { GeminiEngine } from './engines/gemini.engine';
import { StaticRulesEngine } from './engines/static-rules.engine';
import { EvaluationQueueService } from './evaluation-queue.service';
import { EvaluationRunner } from './evaluation-runner.service';
import { EvaluationController } from './evaluation.controller';
import { EvaluationProcessor } from './evaluation.processor';
import { EvaluationService } from './evaluation.service';
import { MatchJudge } from './scoring/match-judge';

/** Measures how well PatchGuard finds bugs, on pull requests whose bugs are known. */
@Module({
  imports: [AiModule, BullModule.registerQueue({ name: EVALUATION_QUEUE })],
  controllers: [EvaluationController],
  providers: [
    EvaluationService,
    EvaluationQueueService,
    EvaluationRunner,
    EvaluationProcessor,
    GeminiEngine,
    StaticRulesEngine,
    MatchJudge,
  ],
  exports: [BullModule],
})
export class EvaluationModule {}
