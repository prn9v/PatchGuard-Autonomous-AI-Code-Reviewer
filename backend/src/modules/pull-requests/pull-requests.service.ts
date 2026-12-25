import { Injectable, NotFoundException } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { Paginated } from '../../common/dto/paginated';
import { toSkipTake } from '../../common/dto/pagination-query.dto';
import { PrismaService } from '../../prisma/prisma.service';
import type { AuthenticatedUser } from '../../shared/interfaces/authenticated-user.interface';
import { visibleRepositories } from '../../shared/utils/repository-visibility';
import type { ListFilesDto } from './dto/list-files.dto';
import type { ListPullRequestsDto } from './dto/list-pull-requests.dto';
import {
  PullRequestDetailDto,
  pullRequestDetailInclude,
  PullRequestFileDto,
  pullRequestInclude,
  PullRequestResponseDto,
} from './dto/pull-request-response.dto';

const POSTGRES_INT_MAX = 2_147_483_647;

@Injectable()
export class PullRequestsService {
  constructor(private readonly prisma: PrismaService) {}

  async list(
    user: AuthenticatedUser,
    query: ListPullRequestsDto,
  ): Promise<Paginated<PullRequestResponseDto>> {
    const where: Prisma.PullRequestWhereInput = {
      repository: visibleRepositories(user),
      repositoryId: query.repositoryId,
      status: query.status,
      ...(query.reviewStatus ? { currentReviewRun: { status: query.reviewStatus } } : {}),
      ...(query.search ? { OR: searchConditions(query.search) } : {}),
    };
    const [pullRequests, total] = await this.prisma.$transaction([
      this.prisma.pullRequest.findMany({
        where,
        include: pullRequestInclude,
        orderBy: [orderBy(query), { id: 'asc' }],
        ...toSkipTake(query),
      }),
      this.prisma.pullRequest.count({ where }),
    ]);
    return new Paginated(pullRequests.map(PullRequestResponseDto.from), total, query);
  }

  async get(user: AuthenticatedUser, id: string): Promise<PullRequestDetailDto> {
    const pullRequest = await this.prisma.pullRequest.findFirst({
      where: { id, repository: visibleRepositories(user) },
      include: pullRequestDetailInclude,
    });
    if (!pullRequest) throw new NotFoundException('Pull request not found');
    return PullRequestDetailDto.fromDetail(pullRequest);
  }

  async listFiles(
    user: AuthenticatedUser,
    id: string,
    query: ListFilesDto,
  ): Promise<Paginated<PullRequestFileDto>> {
    const visible = await this.prisma.pullRequest.count({
      where: { id, repository: visibleRepositories(user) },
    });
    if (visible === 0) throw new NotFoundException('Pull request not found');

    const where = { pullRequestId: id };
    const [files, total] = await this.prisma.$transaction([
      this.prisma.pullRequestFile.findMany({
        where,
        orderBy: [{ [query.sortBy]: query.sortOrder }, { id: 'asc' }],
        ...toSkipTake(query),
      }),
      this.prisma.pullRequestFile.count({ where }),
    ]);
    return new Paginated(files.map(PullRequestFileDto.from), total, query);
  }
}

function searchConditions(search: string): Prisma.PullRequestWhereInput[] {
  const contains = { contains: search, mode: 'insensitive' } as const;
  const number = /^#?(\d{1,10})$/.exec(search)?.[1];
  const prNumber = number ? Number(number) : undefined;
  return [
    { title: contains },
    { author: contains },
    { sourceBranch: contains },
    { repository: { fullName: contains } },
    ...(prNumber !== undefined && prNumber <= POSTGRES_INT_MAX ? [{ prNumber }] : []),
  ];
}

function orderBy({
  sortBy,
  sortOrder,
}: ListPullRequestsDto): Prisma.PullRequestOrderByWithRelationInput {
  switch (sortBy) {
    case 'updatedAt':
      return { githubUpdatedAt: sortOrder };
    case 'createdAt':
      return { githubCreatedAt: sortOrder };
    default:
      return { [sortBy]: sortOrder };
  }
}
