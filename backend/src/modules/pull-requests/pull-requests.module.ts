import { BullModule } from '@nestjs/bullmq';
import { Module } from '@nestjs/common';
import { PULL_REQUEST_IMPORT_QUEUE } from '../../shared/constants/pull-requests';
import { GithubModule } from '../github/github.module';
import { ReviewsModule } from '../reviews/reviews.module';
import { PullRequestImportProcessor } from './pull-request-import.processor';
import { PullRequestImportService } from './pull-request-import.service';
import { PullRequestSyncService } from './pull-request-sync.service';
import { PullRequestsController } from './pull-requests.controller';
import { PullRequestsService } from './pull-requests.service';

@Module({
  imports: [BullModule.registerQueue({ name: PULL_REQUEST_IMPORT_QUEUE }), GithubModule, ReviewsModule],
  controllers: [PullRequestsController],
  providers: [PullRequestsService, PullRequestSyncService, PullRequestImportService, PullRequestImportProcessor],
  exports: [PullRequestSyncService],
})
export class PullRequestsModule {}
