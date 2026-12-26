import { Injectable, Logger } from '@nestjs/common';
import { GithubAccountType, GithubInstallation, Repository } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { GithubApiService } from './github-api.service';
import { GithubAppAuthService } from './github-app-auth.service';
import type { GithubInstallationResponse, GithubRepositoryResponse } from './github.types';

/** Keeps installations and their repositories in step with GitHub. */
@Injectable()
export class InstallationsService {
  private readonly logger = new Logger(InstallationsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly api: GithubApiService,
    private readonly auth: GithubAppAuthService,
  ) {}

  upsertInstallation(installation: GithubInstallationResponse): Promise<GithubInstallation> {
    const data = {
      accountGithubId: BigInt(installation.account.id),
      accountLogin: installation.account.login,
      accountType:
        installation.account.type === 'Organization'
          ? GithubAccountType.ORGANIZATION
          : GithubAccountType.USER,
      suspendedAt: installation.suspended_at ? new Date(installation.suspended_at) : null,
    };
    const installationId = BigInt(installation.id);
    return this.prisma.githubInstallation.upsert({
      where: { installationId },
      create: { installationId, ...data },
      update: data,
    });
  }

  /**
   * Reads the installation and its repositories from GitHub and stores them.
   * `reactivate` lists repositories that were just granted to the app.
   */
  async syncInstallation(installationId: bigint, reactivate: readonly number[] = []): Promise<void> {
    const installation = await this.api.getInstallation(installationId);
    await this.upsertInstallation(installation);
    if (installation.suspended_at) return; // GitHub refuses tokens while suspended.

    const repositories = await this.api.listInstallationRepositories(installationId);
    for (const repository of repositories) {
      await this.upsertRepository(installationId, repository, reactivate.includes(repository.id));
    }
    this.logger.debug(`Installation ${installationId}: synced ${repositories.length} repositories`);
  }

  /**
   * A repository that someone disconnected in PatchGuard stays disconnected.
   * One that lost GitHub access and got it back becomes active again.
   */
  async upsertRepository(
    installationId: bigint,
    source: GithubRepositoryResponse,
    reactivate = false,
  ): Promise<Repository> {
    const githubRepoId = BigInt(source.id);
    const metadata = {
      name: source.name,
      fullName: source.full_name,
      owner: source.owner.login,
      defaultBranch: source.default_branch,
      installationId,
    };
    const existing = await this.prisma.repository.findUnique({
      where: { githubRepoId },
      select: { installationId: true },
    });
    const activate = reactivate || existing?.installationId === null;
    const repository = await this.prisma.repository.upsert({
      where: { githubRepoId },
      create: { githubRepoId, ...metadata },
      update: { ...metadata, ...(activate ? { isActive: true } : {}) },
    });
    await this.grantAccountOwnerAccess(repository.id, installationId);
    return repository;
  }

  async removeInstallation(installationId: bigint): Promise<void> {
    this.auth.forgetInstallation(installationId);
    // Repositories and their history stay; the foreign key sets installationId to null.
    await this.prisma.$transaction([
      this.prisma.repository.updateMany({ where: { installationId }, data: { isActive: false } }),
      this.prisma.githubInstallation.deleteMany({ where: { installationId } }),
    ]);
  }

  async removeRepositories(installationId: bigint, githubRepoIds: readonly number[]): Promise<void> {
    await this.prisma.repository.updateMany({
      where: { installationId, githubRepoId: { in: githubRepoIds.map(BigInt) } },
      data: { isActive: false, installationId: null },
    });
  }

  /** The owner of a personal account can always see that account's repositories. */
  private async grantAccountOwnerAccess(repositoryId: string, installationId: bigint): Promise<void> {
    const installation = await this.prisma.githubInstallation.findUnique({
      where: { installationId },
    });
    if (installation?.accountType !== GithubAccountType.USER) return;
    const owner = await this.prisma.user.findUnique({
      where: { githubUserId: installation.accountGithubId },
      select: { id: true },
    });
    if (!owner) return;
    await this.prisma.repositoryAccess.createMany({
      data: [{ userId: owner.id, repositoryId }],
      skipDuplicates: true,
    });
  }
}
