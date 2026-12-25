import { Controller, Get, Param, ParseUUIDPipe, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { ApiDataResponse, ApiPaginatedResponse } from '../../common/decorators/api-responses.decorator';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import type { Paginated } from '../../common/dto/paginated';
import type { AuthenticatedUser } from '../../shared/interfaces/authenticated-user.interface';
import { ListReviewsDto } from './dto/list-reviews.dto';
import { ReviewResponseDto } from './dto/review-response.dto';
import { ReviewsService } from './reviews.service';

@ApiTags('Reviews')
@ApiBearerAuth()
@Controller('reviews')
export class ReviewsController {
  constructor(private readonly reviews: ReviewsService) {}

  @Get()
  @ApiPaginatedResponse(ReviewResponseDto)
  list(
    @CurrentUser() user: AuthenticatedUser,
    @Query() query: ListReviewsDto,
  ): Promise<Paginated<ReviewResponseDto>> {
    return this.reviews.list(user, query);
  }

  @Get(':id')
  @ApiDataResponse(ReviewResponseDto)
  get(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<ReviewResponseDto> {
    return this.reviews.get(user, id);
  }
}
