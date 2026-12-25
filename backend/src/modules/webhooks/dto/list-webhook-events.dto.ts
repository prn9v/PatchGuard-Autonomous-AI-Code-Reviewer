import { ApiPropertyOptional } from '@nestjs/swagger';
import { WebhookProcessingStatus } from '@prisma/client';
import { IsEnum, IsOptional } from 'class-validator';
import { PaginationQueryDto } from '../../../common/dto/pagination-query.dto';

export class ListWebhookEventsDto extends PaginationQueryDto {
  @ApiPropertyOptional({ enum: WebhookProcessingStatus })
  @IsOptional()
  @IsEnum(WebhookProcessingStatus)
  status?: WebhookProcessingStatus;
}
