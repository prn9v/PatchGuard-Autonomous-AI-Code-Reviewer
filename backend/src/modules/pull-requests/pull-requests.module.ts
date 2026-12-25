import { Module } from '@nestjs/common';
import { GithubModule } from '../github/github.module';
import { ReviewsModule } from '../reviews/reviews.module';
import { PullRequestSyncService } from './pull-request-sync.service';
import { PullRequestsController } from './pull-requests.controller';
import { PullRequestsService } from './pull-requests.service';

@Module({
  imports: [GithubModule, ReviewsModule],
  controllers: [PullRequestsController],
  providers: [PullRequestsService, PullRequestSyncService],
  exports: [PullRequestSyncService],
})
export class PullRequestsModule {}
