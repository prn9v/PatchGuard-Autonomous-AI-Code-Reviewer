import { Controller, Get, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { UserRole } from '@prisma/client';
import { ApiDataResponse, ApiPaginatedResponse } from '../../common/decorators/api-responses.decorator';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { Roles } from '../../common/decorators/roles.decorator';
import type { Paginated } from '../../common/dto/paginated';
import type { AuthenticatedUser } from '../../shared/interfaces/authenticated-user.interface';
import { SystemMetricsService } from '../monitoring/system-metrics.service';
import { AnalyticsService } from './analytics.service';
import { AccuracyQueryDto, AnalyticsQueryDto, ReviewHistoryQueryDto } from './dto/analytics-query.dto';
import {
  AccuracyAnalyticsDto,
  FalsePositivesDto,
  LatencyDto,
  OverviewDto,
  ReviewHistoryItemDto,
  SystemDto,
  TokenUsageDto,
} from './dto/analytics-response.dto';

@ApiTags('Analytics')
@ApiBearerAuth()
@Controller('analytics')
export class AnalyticsController {
  constructor(
    private readonly analytics: AnalyticsService,
    private readonly metrics: SystemMetricsService,
  ) {}

  @Get('overview')
  @ApiDataResponse(OverviewDto)
  overview(@CurrentUser() user: AuthenticatedUser, @Query() query: AnalyticsQueryDto): Promise<OverviewDto> {
    return this.analytics.overview(user, query);
  }

  @Get('accuracy')
  @ApiDataResponse(AccuracyAnalyticsDto)
  accuracy(@CurrentUser() user: AuthenticatedUser, @Query() query: AccuracyQueryDto): Promise<AccuracyAnalyticsDto> {
    return this.analytics.accuracy(user, query);
  }

  @Get('false-positives')
  @ApiDataResponse(FalsePositivesDto)
  falsePositives(@CurrentUser() user: AuthenticatedUser, @Query() query: AnalyticsQueryDto): Promise<FalsePositivesDto> {
    return this.analytics.falsePositives(user, query);
  }

  @Get('latency')
  @ApiDataResponse(LatencyDto)
  latency(@CurrentUser() user: AuthenticatedUser, @Query() query: AnalyticsQueryDto): Promise<LatencyDto> {
    return this.analytics.latency(user, query);
  }

  @Get('token-usage')
  @ApiDataResponse(TokenUsageDto)
  tokenUsage(@CurrentUser() user: AuthenticatedUser, @Query() query: AnalyticsQueryDto): Promise<TokenUsageDto> {
    return this.analytics.tokenUsage(user, query);
  }

  @Get('review-history')
  @ApiPaginatedResponse(ReviewHistoryItemDto)
  reviewHistory(@CurrentUser() user: AuthenticatedUser, @Query() query: ReviewHistoryQueryDto): Promise<Paginated<ReviewHistoryItemDto>> {
    return this.analytics.reviewHistory(user, query);
  }

  @Get('system')
  @Roles(UserRole.ADMIN)
  @ApiDataResponse(SystemDto)
  async system(): Promise<SystemDto> {
    const [queues, history] = await Promise.all([this.metrics.queues(), this.metrics.history()]);
    return { queues, history };
  }
}
