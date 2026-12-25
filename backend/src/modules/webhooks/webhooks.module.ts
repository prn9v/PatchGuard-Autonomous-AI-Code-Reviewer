import { BullModule } from '@nestjs/bullmq';
import { Module } from '@nestjs/common';
import { WEBHOOK_QUEUE } from '../../shared/constants/webhooks';
import { GithubModule } from '../github/github.module';
import { PullRequestsModule } from '../pull-requests/pull-requests.module';
import { WebhookHandlerService } from './webhook-handler.service';
import { WebhookQueueService } from './webhook-queue.service';
import { WebhookRecoveryService } from './webhook-recovery.service';
import { WebhookProcessor } from './webhook.processor';
import { WebhooksController } from './webhooks.controller';
import { WebhooksService } from './webhooks.service';

@Module({
  imports: [BullModule.registerQueue({ name: WEBHOOK_QUEUE }), GithubModule, PullRequestsModule],
  controllers: [WebhooksController],
  providers: [
    WebhooksService,
    WebhookQueueService,
    WebhookRecoveryService,
    WebhookHandlerService,
    WebhookProcessor,
  ],
})
export class WebhooksModule {}
