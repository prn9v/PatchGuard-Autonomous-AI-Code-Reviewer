import { BullModule } from '@nestjs/bullmq';
import { Module } from '@nestjs/common';
import { REVIEW_QUEUE } from '../../shared/constants/reviews';
import { ReviewQueueService } from './review-queue.service';
import { ReviewsController } from './reviews.controller';
import { ReviewsService } from './reviews.service';

@Module({
  imports: [BullModule.registerQueue({ name: REVIEW_QUEUE })],
  controllers: [ReviewsController],
  providers: [ReviewsService, ReviewQueueService],
  exports: [ReviewsService, ReviewQueueService, BullModule],
})
export class ReviewsModule {}
