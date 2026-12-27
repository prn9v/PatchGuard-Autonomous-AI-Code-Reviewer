import { Module } from '@nestjs/common';
import { GithubModule } from '../github/github.module';
import { PublishingModule } from '../publishing/publishing.module';
import { ReviewsModule } from '../reviews/reviews.module';
import { SandboxModule } from '../sandbox/sandbox.module';
import { CodeExplorerAgent } from './agents/code-explorer.agent';
import { DiffPlannerAgent } from './agents/diff-planner.agent';
import { FindingCriticAgent } from './agents/finding-critic.agent';
import { FindingEditorAgent } from './agents/finding-editor.agent';
import { FindingGeneratorAgent } from './agents/finding-generator.agent';
import { PatchGeneratorAgent } from './agents/patch-generator.agent';
import { ReinvestigationPlannerAgent } from './agents/reinvestigation-planner.agent';
import { ReviewPublisherAgent } from './agents/review-publisher.agent';
import { RiskClassifierAgent } from './agents/risk-classifier.agent';
import { SandboxedVerifierAgent } from './agents/sandboxed-verifier.agent';
import { AiController } from './ai.controller';
import { AiService } from './ai.service';
import { CheckpointService } from './checkpoint/checkpoint.service';
import { GeminiService } from './gemini/gemini.service';
import { LlmUsageService } from './gemini/llm-usage.service';
import { InvestigationGraph } from './graph/investigation.graph';
import { InvestigationService } from './investigation.service';
import { ReviewNotifier } from './review-notifier.service';
import { ReviewRecoveryService } from './review-recovery.service';
import { ReviewStore } from './review-store.service';
import { ReviewStreamService } from './review-stream.service';
import { ReviewProcessor } from './review.processor';

@Module({
  imports: [GithubModule, ReviewsModule, SandboxModule, PublishingModule],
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
    LlmUsageService,
    InvestigationGraph,
    DiffPlannerAgent,
    CodeExplorerAgent,
    RiskClassifierAgent,
    FindingGeneratorAgent,
    FindingCriticAgent,
    SandboxedVerifierAgent,
    FindingEditorAgent,
    ReinvestigationPlannerAgent,
    PatchGeneratorAgent,
    ReviewPublisherAgent,
  ],
  exports: [ReviewStore, GeminiService, LlmUsageService, InvestigationGraph],
})
export class AiModule {}
