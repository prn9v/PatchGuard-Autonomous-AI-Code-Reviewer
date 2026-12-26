import { Module } from '@nestjs/common';
import { GithubModule } from '../github/github.module';
import { ReviewPublisherService } from './review-publisher.service';

@Module({
  imports: [GithubModule],
  providers: [ReviewPublisherService],
  exports: [ReviewPublisherService],
})
export class PublishingModule {}
