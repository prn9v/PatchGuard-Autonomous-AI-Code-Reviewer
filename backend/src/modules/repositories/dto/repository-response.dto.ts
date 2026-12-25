import { ApiProperty } from '@nestjs/swagger';
import type { Prisma } from '@prisma/client';
import { ConnectionStatus } from '../../../shared/enums/connection-status.enum';

export const repositoryInclude = {
  installation: { select: { suspendedAt: true } },
  _count: { select: { pullRequests: true } },
} satisfies Prisma.RepositoryInclude;

type RepositoryRecord = Prisma.RepositoryGetPayload<{ include: typeof repositoryInclude }>;

export class RepositoryResponseDto {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty() githubRepoId!: string;
  @ApiProperty() name!: string;
  @ApiProperty() fullName!: string;
  @ApiProperty() owner!: string;
  @ApiProperty() defaultBranch!: string;
  @ApiProperty() isActive!: boolean;
  @ApiProperty({ enum: ConnectionStatus }) connectionStatus!: ConnectionStatus;
  @ApiProperty() pullRequestCount!: number;
  @ApiProperty({ type: Date, nullable: true }) lastActivityAt!: Date | null;
  @ApiProperty() createdAt!: Date;
  @ApiProperty() updatedAt!: Date;

  static from(repository: RepositoryRecord): RepositoryResponseDto {
    return {
      id: repository.id,
      githubRepoId: repository.githubRepoId.toString(),
      name: repository.name,
      fullName: repository.fullName,
      owner: repository.owner,
      defaultBranch: repository.defaultBranch,
      isActive: repository.isActive,
      connectionStatus: connectionStatus(repository),
      pullRequestCount: repository._count.pullRequests,
      lastActivityAt: repository.lastActivityAt,
      createdAt: repository.createdAt,
      updatedAt: repository.updatedAt,
    };
  }
}

function connectionStatus({ installation, isActive }: RepositoryRecord): ConnectionStatus {
  if (!installation) return ConnectionStatus.Uninstalled;
  if (!isActive) return ConnectionStatus.Disconnected;
  return installation.suspendedAt ? ConnectionStatus.Suspended : ConnectionStatus.Connected;
}
