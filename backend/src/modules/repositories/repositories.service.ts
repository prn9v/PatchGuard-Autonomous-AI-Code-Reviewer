import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { Paginated } from '../../common/dto/paginated';
import { toSkipTake } from '../../common/dto/pagination-query.dto';
import { PrismaService } from '../../prisma/prisma.service';
import { ConnectionStatus } from '../../shared/enums/connection-status.enum';
import type { AuthenticatedUser } from '../../shared/interfaces/authenticated-user.interface';
import { visibleRepositories } from '../../shared/utils/repository-visibility';
import type { ListRepositoriesDto } from './dto/list-repositories.dto';
import { repositoryInclude, RepositoryResponseDto } from './dto/repository-response.dto';

@Injectable()
export class RepositoriesService {
  constructor(private readonly prisma: PrismaService) {}

  async list(
    user: AuthenticatedUser,
    query: ListRepositoriesDto,
  ): Promise<Paginated<RepositoryResponseDto>> {
    const where: Prisma.RepositoryWhereInput = {
      ...visibleRepositories(user),
      isActive: query.isActive,
      ...(query.search ? { fullName: { contains: query.search, mode: 'insensitive' } } : {}),
    };
    const [repositories, total] = await this.prisma.$transaction([
      this.prisma.repository.findMany({
        where,
        include: repositoryInclude,
        orderBy: [orderBy(query), { id: 'asc' }],
        ...toSkipTake(query),
      }),
      this.prisma.repository.count({ where }),
    ]);
    return new Paginated(repositories.map(RepositoryResponseDto.from), total, query);
  }

  async get(user: AuthenticatedUser, id: string): Promise<RepositoryResponseDto> {
    const repository = await this.prisma.repository.findFirst({
      where: { id, ...visibleRepositories(user) },
      include: repositoryInclude,
    });
    if (!repository) throw new NotFoundException('Repository not found');
    return RepositoryResponseDto.from(repository);
  }

  /** Stops reviews but keeps the pull request and review history. */
  async disconnect(user: AuthenticatedUser, id: string): Promise<void> {
    await this.setActive(user, id, false);
  }

  async reconnect(user: AuthenticatedUser, id: string): Promise<RepositoryResponseDto> {
    const { connectionStatus } = await this.get(user, id);
    if (connectionStatus === ConnectionStatus.Uninstalled) {
      throw new ConflictException('Install the GitHub App on this repository first');
    }
    await this.setActive(user, id, true);
    return this.get(user, id);
  }

  private async setActive(user: AuthenticatedUser, id: string, isActive: boolean): Promise<void> {
    const { count } = await this.prisma.repository.updateMany({
      where: { id, ...visibleRepositories(user) },
      data: { isActive },
    });
    if (count === 0) throw new NotFoundException('Repository not found');
  }
}

function orderBy({
  sortBy,
  sortOrder,
}: ListRepositoriesDto): Prisma.RepositoryOrderByWithRelationInput {
  return sortBy === 'lastActivityAt'
    ? { lastActivityAt: { sort: sortOrder, nulls: 'last' } }
    : { [sortBy]: sortOrder };
}
