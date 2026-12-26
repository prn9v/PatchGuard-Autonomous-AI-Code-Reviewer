import { Module } from '@nestjs/common';
import { AiModule } from '../ai/ai.module';
import { GithubModule } from '../github/github.module';
import { PublishingModule } from '../publishing/publishing.module';
import { ReviewsModule } from '../reviews/reviews.module';
import { ApprovalsController } from './approvals.controller';
import { ApprovalsService } from './approvals.service';
import { ReviewPermissionService } from './review-permission.service';

@Module({
  imports: [AiModule, GithubModule, PublishingModule, ReviewsModule],
  controllers: [ApprovalsController],
  providers: [ApprovalsService, ReviewPermissionService],
})
export class ApprovalsModule {}
