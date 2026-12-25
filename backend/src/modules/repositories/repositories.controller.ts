import {
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
} from '@nestjs/common';
import { ApiBearerAuth, ApiNoContentResponse, ApiTags } from '@nestjs/swagger';
import { ApiDataResponse, ApiPaginatedResponse } from '../../common/decorators/api-responses.decorator';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import type { Paginated } from '../../common/dto/paginated';
import type { AuthenticatedUser } from '../../shared/interfaces/authenticated-user.interface';
import { ListRepositoriesDto } from './dto/list-repositories.dto';
import { RepositoryResponseDto } from './dto/repository-response.dto';
import { RepositoriesService } from './repositories.service';

@ApiTags('Repositories')
@ApiBearerAuth()
@Controller('repositories')
export class RepositoriesController {
  constructor(private readonly repositories: RepositoriesService) {}

  @Get()
  @ApiPaginatedResponse(RepositoryResponseDto)
  list(
    @CurrentUser() user: AuthenticatedUser,
    @Query() query: ListRepositoriesDto,
  ): Promise<Paginated<RepositoryResponseDto>> {
    return this.repositories.list(user, query);
  }

  @Get(':id')
  @ApiDataResponse(RepositoryResponseDto)
  get(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<RepositoryResponseDto> {
    return this.repositories.get(user, id);
  }

  /** Disconnects the repository. Its history is kept and it can be reconnected. */
  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiNoContentResponse()
  disconnect(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<void> {
    return this.repositories.disconnect(user, id);
  }

  @Post(':id/reconnect')
  @HttpCode(HttpStatus.OK)
  @ApiDataResponse(RepositoryResponseDto)
  reconnect(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<RepositoryResponseDto> {
    return this.repositories.reconnect(user, id);
  }
}
