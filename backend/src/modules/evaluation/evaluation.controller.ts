import { Body, Controller, Get, HttpCode, HttpStatus, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { UserRole } from '@prisma/client';
import { ApiDataResponse, ApiPaginatedResponse } from '../../common/decorators/api-responses.decorator';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { Roles } from '../../common/decorators/roles.decorator';
import type { Paginated } from '../../common/dto/paginated';
import type { AuthenticatedUser } from '../../shared/interfaces/authenticated-user.interface';
import { ListEvaluationResultsDto, ListEvaluationsDto, RunEvaluationDto } from './dto/evaluation-query.dto';
import { BenchmarkDto, EvaluationDetailDto, EvaluationResultDto, EvaluationRunDto } from './dto/evaluation-response.dto';
import { EvaluationService } from './evaluation.service';

/** The benchmark contains no customer code, so every signed-in user may read the results. Only admins can spend money on a run. */
@ApiTags('Evaluations')
@ApiBearerAuth()
@Controller('evaluations')
export class EvaluationController {
  constructor(private readonly evaluations: EvaluationService) {}

  @Post('run')
  @Roles(UserRole.ADMIN)
  @Throttle({ default: { ttl: 60_000, limit: 30 } })
  @HttpCode(HttpStatus.ACCEPTED)
  @ApiDataResponse(EvaluationRunDto, HttpStatus.ACCEPTED)
  run(@CurrentUser() user: AuthenticatedUser, @Body() body: RunEvaluationDto): Promise<EvaluationRunDto> {
    return this.evaluations.start(user, body);
  }

  @Get()
  @ApiPaginatedResponse(EvaluationRunDto)
  list(@Query() query: ListEvaluationsDto): Promise<Paginated<EvaluationRunDto>> {
    return this.evaluations.list(query);
  }

  @Get('dataset')
  @ApiDataResponse(BenchmarkDto)
  dataset(): BenchmarkDto {
    return this.evaluations.dataset();
  }

  @Get(':id')
  @ApiDataResponse(EvaluationDetailDto)
  get(@Param('id', ParseUUIDPipe) id: string): Promise<EvaluationDetailDto> {
    return this.evaluations.get(id);
  }

  @Get(':id/results')
  @ApiPaginatedResponse(EvaluationResultDto)
  results(@Param('id', ParseUUIDPipe) id: string, @Query() query: ListEvaluationResultsDto): Promise<Paginated<EvaluationResultDto>> {
    return this.evaluations.results(id, query);
  }

  @Post(':id/cancel')
  @Roles(UserRole.ADMIN)
  @HttpCode(HttpStatus.OK)
  @ApiDataResponse(EvaluationDetailDto)
  cancel(@Param('id', ParseUUIDPipe) id: string): Promise<EvaluationDetailDto> {
    return this.evaluations.cancel(id);
  }
}
