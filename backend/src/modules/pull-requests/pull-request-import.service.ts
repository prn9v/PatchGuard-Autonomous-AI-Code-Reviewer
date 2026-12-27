import { Injectable, Logger } from '@nestjs/common';
import { type Prisma, PullRequestStatus } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import type { AuthenticatedUser } from '../../shared/interfaces/authenticated-user.interface';
import { errorMessage } from '../../shared/utils/errors';
import { visibleRepositories } from '../../shared/utils/repository-visibility';
import { GithubApiService } from '../github/github-api.service';
import { InstallationsService } from '../github/installations.service';
import { PullRequestSyncService } from './pull-request-sync.service';

/** Leaves time to answer before the dashboard's proxy gives up after 30 seconds. */
const MAX_WAIT_MS = 20_000;

export interface ImportResult {
  /** Connected repositories that were compared with GitHub. */
  repositories: number;
  /** Pull requests that were new or had changed. */
  updated: number;
  /** Accounts and repositories that GitHub did not let PatchGuard read completely. */
  failed: string[];
}

/**
 * Compares the open pull requests of connected repositories with GitHub. This
 * finds the ones that existed before the repository was connected, and those
 * whose webhook never arrived, for example on a computer GitHub cannot reach.
 */
@Injectable()
export class PullRequestImportService {
  private readonly logger = new Logger(PullRequestImportService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly github: GithubApiService,
    private readonly installations: InstallationsService,
    private readonly sync: PullRequestSyncService,
  ) {}

  /** Null when the import takes longer. It goes on in the background. */
  async importFor(user: AuthenticatedUser): Promise<ImportResult | null> {
    const running = this.importAll(visibleRepositories(user));
    let timer: NodeJS.Timeout | undefined;
    const timeout = new Promise<null>((resolve) => {
      timer = setTimeout(() => resolve(null), MAX_WAIT_MS);
    });
    // Without this, a failure after the time limit would be unhandled.
    running.catch((error: unknown) => this.logger.error(`Import failed: ${errorMessage(error)}`));
    try {
      return await Promise.race([running, timeout]);
    } finally {
      clearTimeout(timer);
    }
  }

  async importAll(scope: Prisma.RepositoryWhereInput = {}): Promise<ImportResult> {
    const result: ImportResult = { repositories: 0, updated: 0, failed: [] };
    const installations = await this.prisma.githubInstallation.findMany({
      where: { suspendedAt: null, repositories: { some: scope } },
      orderBy: { accountLogin: 'asc' },
    });
    for (const { installationId, accountLogin } of installations) {
      // Also finds repositories that were added to the installation since.
      const read = await this.attempt(accountLogin, result, () => this.installations.syncInstallation(installationId));
      if (!read) continue;
      const repositories = await this.prisma.repository.findMany({
        where: { AND: [scope, { installationId, isActive: true }] },
        orderBy: { fullName: 'asc' },
        select: { id: true, fullName: true },
      });
      for (const repository of repositories) {
        result.repositories += 1;
        await this.attempt(repository.fullName, result, () => this.importRepository({ ...repository, installationId }, result));
      }
    }
    if (result.updated > 0) this.logger.log(`Imported ${result.updated} new or changed pull requests`);
    return result;
  }

  private async importRepository(
    repository: { id: string; fullName: string; installationId: bigint },
    result: ImportResult,
  ): Promise<void> {
    const [open, stored] = await Promise.all([
      this.github.listOpenPullRequests(repository),
      this.prisma.pullRequest.findMany({
        where: { repositoryId: repository.id },
        select: { prNumber: true, status: true, githubUpdatedAt: true },
      }),
    ]);
    const known = new Map(stored.map((pullRequest) => [pullRequest.prNumber, pullRequest]));
    const changed = open.filter(({ number, updated_at: updatedAt }) => {
      const pullRequest = known.get(number);
      return !pullRequest || pullRequest.githubUpdatedAt < new Date(updatedAt);
    });
    // Stored as open but missing on GitHub's list: closed or merged in the meantime.
    const openNumbers = new Set(open.map(({ number }) => number));
    const ended = stored.filter(({ prNumber, status }) => status === PullRequestStatus.OPEN && !openNumbers.has(prNumber));

    for (const number of [...changed.map(({ number }) => number), ...ended.map(({ prNumber }) => prNumber)]) {
      const done = await this.attempt(repository.fullName, result, () => this.sync.sync(repository, number));
      if (done) result.updated += 1;
    }
  }

  /** One repository or pull request that cannot be read must not stop the others. */
  private async attempt(name: string, result: ImportResult, work: () => Promise<void>): Promise<boolean> {
    try {
      await work();
      return true;
    } catch (error) {
      this.logger.warn(`Import of ${name}: ${errorMessage(error)}`);
      if (!result.failed.includes(name)) result.failed.push(name);
      return false;
    }
  }
}
