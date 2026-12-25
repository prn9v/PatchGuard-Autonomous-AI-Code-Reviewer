import { Module } from '@nestjs/common';
import { GithubModule } from '../github/github.module';
import { ReviewsModule } from '../reviews/reviews.module';
import { CodeExplorerAgent } from './agents/code-explorer.agent';
import { DiffPlannerAgent } from './agents/diff-planner.agent';
import { FindingCriticAgent } from './agents/finding-critic.agent';
import { FindingGeneratorAgent } from './agents/finding-generator.agent';
import { RiskClassifierAgent } from './agents/risk-classifier.agent';
import { AiController } from './ai.controller';
import { AiService } from './ai.service';
import { CheckpointService } from './checkpoint/checkpoint.service';
import { GeminiService } from './gemini/gemini.service';
import { InvestigationGraph } from './graph/investigation.graph';
import { InvestigationService } from './investigation.service';
import { ReviewNotifier } from './review-notifier.service';
import { ReviewRecoveryService } from './review-recovery.service';
import { ReviewStore } from './review-store.service';
import { ReviewStreamService } from './review-stream.service';
import { ReviewProcessor } from './review.processor';

@Module({
  imports: [GithubModule, ReviewsModule],
  controllers: [AiController],
  providers: [
    AiService,
    ReviewStreamService,
    ReviewNotifier,
    ReviewStore,
    ReviewProcessor,
    ReviewRecoveryService,
    InvestigationService,
    CheckpointService,
    GeminiService,
    InvestigationGraph,
    DiffPlannerAgent,
    CodeExplorerAgent,
    RiskClassifierAgent,
    FindingGeneratorAgent,
    FindingCriticAgent,
  ],
})
export class AiModule {}
