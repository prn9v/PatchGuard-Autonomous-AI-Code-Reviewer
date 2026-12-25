import {
  Controller,
  Get,
  Headers,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  Req,
} from '@nestjs/common';
import { ApiBearerAuth, ApiHeader, ApiTags, ApiUnauthorizedResponse } from '@nestjs/swagger';
import { SkipThrottle } from '@nestjs/throttler';
import { UserRole } from '@prisma/client';
import type { Request } from 'express';
import { ApiDataResponse, ApiPaginatedResponse } from '../../common/decorators/api-responses.decorator';
import { Public } from '../../common/decorators/public.decorator';
import { Roles } from '../../common/decorators/roles.decorator';
import { ErrorResponseDto } from '../../common/dto/error-response.dto';
import type { Paginated } from '../../common/dto/paginated';
import { ListWebhookEventsDto } from './dto/list-webhook-events.dto';
import { WebhookEventDto, WebhookReceiptDto } from './dto/webhook-responses.dto';
import { WebhooksService } from './webhooks.service';

@ApiTags('Webhooks')
@Controller('webhooks')
export class WebhooksController {
  constructor(private readonly webhooks: WebhooksService) {}

  /** Called by GitHub. The body reaches this route unparsed so its signature can be checked. */
  @Public()
  @SkipThrottle()
  @Post('github')
  @HttpCode(HttpStatus.ACCEPTED)
  @ApiHeader({ name: 'X-Hub-Signature-256', required: true })
  @ApiHeader({ name: 'X-GitHub-Delivery', required: true })
  @ApiHeader({ name: 'X-GitHub-Event', required: true })
  @ApiDataResponse(WebhookReceiptDto, HttpStatus.ACCEPTED)
  @ApiUnauthorizedResponse({ type: ErrorResponseDto })
  receive(
    @Req() request: Request,
    @Headers('x-hub-signature-256') signature?: string,
    @Headers('x-github-delivery') deliveryId?: string,
    @Headers('x-github-event') eventType?: string,
  ): Promise<WebhookReceiptDto> {
    return this.webhooks.receive({ body: request.body as unknown, signature, deliveryId, eventType });
  }

  /** Admin only. Payloads are not included. */
  @Get('events')
  @Roles(UserRole.ADMIN)
  @ApiBearerAuth()
  @ApiPaginatedResponse(WebhookEventDto)
  listEvents(@Query() query: ListWebhookEventsDto): Promise<Paginated<WebhookEventDto>> {
    return this.webhooks.listEvents(query);
  }

  /** Admin only. Queues a failed event again. */
  @Post('events/:id/retry')
  @Roles(UserRole.ADMIN)
  @HttpCode(HttpStatus.ACCEPTED)
  @ApiBearerAuth()
  @ApiDataResponse(WebhookEventDto, HttpStatus.ACCEPTED)
  retry(@Param('id', ParseUUIDPipe) id: string): Promise<WebhookEventDto> {
    return this.webhooks.retry(id);
  }
}
