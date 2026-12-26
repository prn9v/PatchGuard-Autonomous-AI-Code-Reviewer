import { Controller, Get, HttpCode, HttpStatus, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { ApiDataResponse, ApiPaginatedResponse } from '../../common/decorators/api-responses.decorator';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import type { Paginated } from '../../common/dto/paginated';
import type { AuthenticatedUser } from '../../shared/interfaces/authenticated-user.interface';
import { ImportResultDto } from './dto/import-result.dto';
import { ListFilesDto } from './dto/list-files.dto';
import { ListPullRequestsDto } from './dto/list-pull-requests.dto';
import {
  PullRequestDetailDto,
  PullRequestFileDto,
  PullRequestResponseDto,
} from './dto/pull-request-response.dto';
import { PullRequestImportService } from './pull-request-import.service';
import { PullRequestsService } from './pull-requests.service';

@ApiTags('Pull requests')
@ApiBearerAuth()
@Controller('pull-requests')
export class PullRequestsController {
  constructor(
    private readonly pullRequests: PullRequestsService,
    private readonly imports: PullRequestImportService,
  ) {}

  @Get()
  @ApiPaginatedResponse(PullRequestResponseDto)
  list(
    @CurrentUser() user: AuthenticatedUser,
    @Query() query: ListPullRequestsDto,
  ): Promise<Paginated<PullRequestResponseDto>> {
    return this.pullRequests.list(user, query);
  }

  @Post('import')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Read the open pull requests of your connected repositories from GitHub' })
  @ApiDataResponse(ImportResultDto)
  async import(@CurrentUser() user: AuthenticatedUser): Promise<ImportResultDto> {
    const result = await this.imports.importFor(user);
    return result ? { finished: true, ...result } : { finished: false, repositories: 0, updated: 0, failed: [] };
  }

  @Get(':id')
  @ApiDataResponse(PullRequestDetailDto)
  get(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<PullRequestDetailDto> {
    return this.pullRequests.get(user, id);
  }

  @Get(':id/files')
  @ApiPaginatedResponse(PullRequestFileDto)
  listFiles(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Query() query: ListFilesDto,
  ): Promise<Paginated<PullRequestFileDto>> {
    return this.pullRequests.listFiles(user, id, query);
  }
}
