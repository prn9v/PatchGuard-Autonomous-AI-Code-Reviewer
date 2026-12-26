import {
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  Sse,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiHeader, ApiOperation, ApiProduces, ApiTags } from '@nestjs/swagger';
import type { Observable } from 'rxjs';
import { ApiDataResponse, ApiPaginatedResponse } from '../../common/decorators/api-responses.decorator';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import type { Paginated } from '../../common/dto/paginated';
import { PaginationQueryDto } from '../../common/dto/pagination-query.dto';
import type { AuthenticatedUser } from '../../shared/interfaces/authenticated-user.interface';
import { ReviewResponseDto } from '../reviews/dto/review-response.dto';
import { AiService } from './ai.service';
import { ListFindingsDto, StartReviewDto } from './dto/investigation-query.dto';
import { AgentLogDto, FindingResponseDto, InvestigationResponseDto } from './dto/investigation-response.dto';
import { VerificationRunDto } from './dto/verification-response.dto';
import { ReviewAccessGuard } from './review-access.guard';
import { ReviewStreamService, type StreamMessage } from './review-stream.service';

@ApiTags('Investigations')
@ApiBearerAuth()
@Controller('reviews')
export class AiController {
  constructor(
    private readonly ai: AiService,
    private readonly streams: ReviewStreamService,
  ) {}

  @Post(':prId/start')
  @HttpCode(HttpStatus.ACCEPTED)
  @ApiOperation({ summary: 'Queue the review of the head commit of a pull request' })
  @ApiDataResponse(ReviewResponseDto, HttpStatus.ACCEPTED)
  start(
    @CurrentUser() user: AuthenticatedUser,
    @Param('prId', ParseUUIDPipe) pullRequestId: string,
    @Body() body: StartReviewDto,
  ): Promise<ReviewResponseDto> {
    return this.ai.start(user, pullRequestId, body);
  }

  @Post(':reviewId/cancel')
  @HttpCode(HttpStatus.OK)
  @ApiDataResponse(ReviewResponseDto)
  cancel(
    @CurrentUser() user: AuthenticatedUser,
    @Param('reviewId', ParseUUIDPipe) reviewId: string,
  ): Promise<ReviewResponseDto> {
    return this.ai.cancel(user, reviewId);
  }

  @Get(':reviewId/findings')
  @ApiOperation({ summary: 'Accepted findings, or others with the status filter' })
  @ApiPaginatedResponse(FindingResponseDto)
  findings(
    @CurrentUser() user: AuthenticatedUser,
    @Param('reviewId', ParseUUIDPipe) reviewId: string,
    @Query() query: ListFindingsDto,
  ): Promise<Paginated<FindingResponseDto>> {
    return this.ai.findings(user, reviewId, query);
  }

  @Get(':reviewId/investigation')
  @ApiDataResponse(InvestigationResponseDto)
  investigation(
    @CurrentUser() user: AuthenticatedUser,
    @Param('reviewId', ParseUUIDPipe) reviewId: string,
  ): Promise<InvestigationResponseDto> {
    return this.ai.investigation(user, reviewId);
  }

  @Get(':reviewId/verification')
  @ApiOperation({ summary: 'What the sandbox executed: tests, static analysis, logs, and a verdict for each finding' })
  @ApiDataResponse(VerificationRunDto)
  verification(
    @CurrentUser() user: AuthenticatedUser,
    @Param('reviewId', ParseUUIDPipe) reviewId: string,
  ): Promise<VerificationRunDto[]> {
    return this.ai.verification(user, reviewId);
  }

  @Get(':reviewId/logs')
  @ApiPaginatedResponse(AgentLogDto)
  logs(
    @CurrentUser() user: AuthenticatedUser,
    @Param('reviewId', ParseUUIDPipe) reviewId: string,
    @Query() query: PaginationQueryDto,
  ): Promise<Paginated<AgentLogDto>> {
    return this.ai.logs(user, reviewId, query);
  }

  @Sse(':reviewId/stream')
  @UseGuards(ReviewAccessGuard)
  @ApiOperation({ summary: 'Events of a review as server-sent events. Ends with a stream_end event.' })
  @ApiProduces('text/event-stream')
  @ApiHeader({ name: 'Last-Event-ID', required: false, description: 'Continue after this event' })
  stream(
    @Param('reviewId', ParseUUIDPipe) reviewId: string,
    @Headers('last-event-id') lastEventId?: string,
  ): Observable<StreamMessage> {
    return this.streams.stream(reviewId, lastEventId);
  }
}
