import { ApiProperty } from '@nestjs/swagger';
import { Prisma, WebhookProcessingStatus } from '@prisma/client';

export enum WebhookReceipt {
  Accepted = 'accepted',
  Duplicate = 'duplicate',
  Ignored = 'ignored',
}

export class WebhookReceiptDto {
  @ApiProperty({ enum: WebhookReceipt }) result!: WebhookReceipt;
}

/** Everything except the payload, which can be large and hold private code details. */
export const webhookEventSelect = {
  id: true,
  githubDeliveryId: true,
  eventType: true,
  action: true,
  processingStatus: true,
  attempts: true,
  lastError: true,
  receivedAt: true,
  processedAt: true,
} satisfies Prisma.WebhookEventSelect;

export class WebhookEventDto {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty() githubDeliveryId!: string;
  @ApiProperty() eventType!: string;
  @ApiProperty({ type: String, nullable: true }) action!: string | null;
  @ApiProperty({ enum: WebhookProcessingStatus }) processingStatus!: WebhookProcessingStatus;
  @ApiProperty() attempts!: number;
  @ApiProperty({ type: String, nullable: true }) lastError!: string | null;
  @ApiProperty() receivedAt!: Date;
  @ApiProperty({ type: Date, nullable: true }) processedAt!: Date | null;
}
