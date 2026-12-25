import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import { Prisma, WebhookProcessingStatus } from '@prisma/client';
import { Paginated } from '../../common/dto/paginated';
import { toSkipTake } from '../../common/dto/pagination-query.dto';
import type { AppConfig } from '../../config/configuration';
import { PrismaService } from '../../prisma/prisma.service';
import { APP_CONFIG } from '../../shared/constants/injection-tokens';
import { GithubEvent, SUPPORTED_ACTIONS } from '../../shared/enums/webhook.enums';
import { errorMessage } from '../../shared/utils/errors';
import { isUniqueViolation } from '../../shared/utils/prisma-errors';
import { isValidWebhookSignature } from '../../shared/utils/webhook-signature';
import type { ListWebhookEventsDto } from './dto/list-webhook-events.dto';
import {
  WebhookEventDto,
  webhookEventSelect,
  WebhookReceipt,
  WebhookReceiptDto,
} from './dto/webhook-responses.dto';
import { isRecord } from './webhook-payloads';
import { WebhookQueueService } from './webhook-queue.service';

export interface WebhookDelivery {
  body: unknown;
  signature?: string;
  deliveryId?: string;
  eventType?: string;
}

const DELIVERY_ID_PATTERN = /^[\w-]{1,100}$/;

@Injectable()
export class WebhooksService {
  private readonly logger = new Logger(WebhooksService.name);

  constructor(
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    private readonly prisma: PrismaService,
    private readonly queue: WebhookQueueService,
  ) {}

  /** Verifies, stores and queues a delivery. GitHub API work happens in the worker. */
  async receive({ body, signature, deliveryId, eventType }: WebhookDelivery): Promise<WebhookReceiptDto> {
    const rawBody = this.verify(body, signature);
    if (!deliveryId || !DELIVERY_ID_PATTERN.test(deliveryId)) {
      throw new BadRequestException('X-GitHub-Delivery is missing or invalid');
    }
    if (!eventType) throw new BadRequestException('X-GitHub-Event is missing');

    const payload = parseJsonObject(rawBody);
    if (eventType === GithubEvent.Ping) return { result: WebhookReceipt.Accepted };

    const action = typeof payload.action === 'string' ? payload.action : null;
    if (!action || !SUPPORTED_ACTIONS.get(eventType)?.has(action)) {
      return { result: WebhookReceipt.Ignored };
    }

    try {
      const { id } = await this.prisma.webhookEvent.create({
        data: { githubDeliveryId: deliveryId, eventType, action, payload },
        select: { id: true },
      });
      await this.tryEnqueue(id);
      return { result: WebhookReceipt.Accepted };
    } catch (error) {
      if (!isUniqueViolation(error)) throw error;
      return this.receiveAgain(deliveryId);
    }
  }

  async listEvents(query: ListWebhookEventsDto): Promise<Paginated<WebhookEventDto>> {
    const where = { processingStatus: query.status };
    const [events, total] = await this.prisma.$transaction([
      this.prisma.webhookEvent.findMany({
        where,
        select: webhookEventSelect,
        orderBy: [{ receivedAt: query.sortOrder }, { id: 'asc' }],
        ...toSkipTake(query),
      }),
      this.prisma.webhookEvent.count({ where }),
    ]);
    return new Paginated(events, total, query);
  }

  async retry(id: string): Promise<WebhookEventDto> {
    const event = await this.prisma.webhookEvent.findUnique({ where: { id }, select: webhookEventSelect });
    if (!event) throw new NotFoundException('Webhook event not found');
    if (event.processingStatus !== WebhookProcessingStatus.FAILED) {
      throw new ConflictException('Only failed events can be retried');
    }
    await this.requeue(id);
    return this.prisma.webhookEvent.findUniqueOrThrow({ where: { id }, select: webhookEventSelect });
  }

  private verify(body: unknown, signature: string | undefined): Buffer {
    const secret = this.config.github.webhookSecret;
    if (!secret) throw new ServiceUnavailableException('Webhooks are not configured');
    if (!Buffer.isBuffer(body) || !isValidWebhookSignature(body, signature, secret)) {
      throw new UnauthorizedException('Invalid webhook signature');
    }
    return body;
  }

  /** "Redeliver" on GitHub reuses the delivery id. It retries an event that failed here. */
  private async receiveAgain(githubDeliveryId: string): Promise<WebhookReceiptDto> {
    const event = await this.prisma.webhookEvent.findUniqueOrThrow({
      where: { githubDeliveryId },
      select: { id: true, processingStatus: true },
    });
    if (event.processingStatus !== WebhookProcessingStatus.FAILED) {
      return { result: WebhookReceipt.Duplicate };
    }
    await this.requeue(event.id);
    return { result: WebhookReceipt.Accepted };
  }

  private async requeue(id: string): Promise<void> {
    await this.prisma.webhookEvent.update({
      where: { id },
      data: {
        processingStatus: WebhookProcessingStatus.RECEIVED,
        attempts: 0,
        lastError: null,
        processedAt: null,
      },
    });
    await this.tryEnqueue(id);
  }

  /**
   * The event is already stored, so a Redis outage must not fail the delivery.
   * It stays RECEIVED, and the recovery job queues it later.
   */
  private async tryEnqueue(id: string): Promise<void> {
    try {
      await this.queue.enqueue(id);
    } catch (error) {
      this.logger.error(`Webhook event ${id} was stored but not queued: ${errorMessage(error)}`);
      return;
    }
    // The worker may already have moved the event further.
    await this.prisma.webhookEvent.updateMany({
      where: { id, processingStatus: WebhookProcessingStatus.RECEIVED },
      data: { processingStatus: WebhookProcessingStatus.QUEUED },
    });
  }
}

function parseJsonObject(body: Buffer): Prisma.InputJsonObject & { action?: unknown } {
  let value: unknown;
  try {
    value = JSON.parse(body.toString('utf8'));
  } catch {
    throw new BadRequestException('Set the webhook content type to application/json');
  }
  if (!isRecord(value)) throw new BadRequestException('The payload must be a JSON object');
  return value as Prisma.InputJsonObject;
}
