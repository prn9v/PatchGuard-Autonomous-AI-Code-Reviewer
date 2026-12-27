import { Injectable, Logger } from '@nestjs/common';
import { Prisma, PullRequestStatus, Repository } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { GithubApiService } from '../github/github-api.service';
import type {
  GithubCommitResponse,
  GithubPullRequestFileResponse,
  GithubPullRequestResponse,
} from '../github/github.types';
import { ReviewQueueService } from '../reviews/review-queue.service';
import { ReviewsService } from '../reviews/reviews.service';

type SyncTarget = Pick<Repository, 'id' | 'fullName'> & { installationId: bigint };

/**
 * Copies a pull request from GitHub into the database. It always reads the
 * current state instead of trusting the webhook payload, so deliveries that
 * arrive late, twice or out of order all lead to the same result.
 */
@Injectable()
export class PullRequestSyncService {
  private readonly logger = new Logger(PullRequestSyncService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly github: GithubApiService,
    private readonly reviews: ReviewsService,
    private readonly reviewQueue: ReviewQueueService,
  ) {}

  async sync(repository: SyncTarget, prNumber: number): Promise<void> {
    const ref = {
      installationId: repository.installationId,
      fullName: repository.fullName,
      number: prNumber,
    };
    const source = await this.github.getPullRequest(ref);
    const [files, commits] = await Promise.all([
      this.github.listPullRequestFiles(ref),
      this.github.listPullRequestCommits(ref),
    ]);

    const pendingReviewId = await this.prisma.$transaction(
      (tx) => this.store(tx, repository.id, source, files, commits),
      { timeout: 30_000, maxWait: 10_000 },
    );
    // Only after the commit, so that the worker is sure to find the run.
    if (pendingReviewId) await this.reviewQueue.tryEnqueue(pendingReviewId);
  }

  private async store(
    tx: Prisma.TransactionClient,
    repositoryId: string,
    source: GithubPullRequestResponse,
    files: GithubPullRequestFileResponse[],
    commits: GithubCommitResponse[],
  ): Promise<string | null> {
    // One writer per pull request, including while its row does not exist yet.
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`${repositoryId}#${source.number}`}, 0))`;

    const key = { repositoryId_prNumber: { repositoryId, prNumber: source.number } };
    const updatedAt = new Date(source.updated_at);
    const existing = await tx.pullRequest.findUnique({
      where: key,
      select: { githubUpdatedAt: true },
    });
    if (existing && existing.githubUpdatedAt > updatedAt) {
      this.logger.debug(`PR #${source.number}: a newer version is already stored`);
      return null;
    }

    const data = toPullRequestData(source);
    const pullRequest = await tx.pullRequest.upsert({
      where: key,
      create: { repositoryId, prNumber: source.number, ...data },
      update: data,
    });
    const pullRequestId = pullRequest.id;

    await tx.pullRequestFile.deleteMany({ where: { pullRequestId } });
    await tx.pullRequestFile.createMany({
      data: files.map((file) => ({ pullRequestId, ...toFileData(file) })),
      skipDuplicates: true,
    });
    await tx.pullRequestCommit.deleteMany({ where: { pullRequestId } });
    await tx.pullRequestCommit.createMany({
      data: commits.map((commit, position) => ({ pullRequestId, position, ...toCommitData(commit) })),
      skipDuplicates: true,
    });

    const pendingReviewId = await this.reviews.reconcile(tx, pullRequest);
    const { name, full_name: fullName, owner, default_branch: defaultBranch } = source.base.repo;
    await tx.repository.update({
      where: { id: repositoryId },
      data: { name, fullName, owner: owner.login, defaultBranch },
    });
    await tx.repository.updateMany({
      where: {
        id: repositoryId,
        OR: [{ lastActivityAt: null }, { lastActivityAt: { lt: updatedAt } }],
      },
      data: { lastActivityAt: updatedAt },
    });
    return pendingReviewId;
  }
}

function toPullRequestData(source: GithubPullRequestResponse) {
  return {
    githubPrId: BigInt(source.id),
    title: source.title,
    description: source.body,
    sourceBranch: source.head.ref,
    targetBranch: source.base.ref,
    // GitHub returns no user for deleted accounts and shows them as "ghost".
    author: source.user?.login ?? 'ghost',
    authorAvatarUrl: source.user?.avatar_url ?? null,
    htmlUrl: source.html_url,
    commitSha: source.head.sha,
    baseCommitSha: source.base.sha,
    status: toStatus(source),
    additions: source.additions,
    deletions: source.deletions,
    changedFiles: source.changed_files,
    commitCount: source.commits,
    githubCreatedAt: new Date(source.created_at),
    githubUpdatedAt: new Date(source.updated_at),
  };
}

function toStatus({ state, merged }: GithubPullRequestResponse): PullRequestStatus {
  if (merged) return PullRequestStatus.MERGED;
  return state === 'open' ? PullRequestStatus.OPEN : PullRequestStatus.CLOSED;
}

function toFileData(file: GithubPullRequestFileResponse) {
  return {
    filename: file.filename,
    previousFilename: file.previous_filename ?? null,
    status: file.status,
    additions: file.additions,
    deletions: file.deletions,
    changes: file.changes,
    patch: file.patch ?? null,
  };
}

function toCommitData({ sha, commit, author }: GithubCommitResponse) {
  const date = commit.committer?.date ?? commit.author?.date;
  return {
    sha,
    message: commit.message,
    authorName: author?.login ?? commit.author?.name ?? 'Unknown',
    committedAt: date ? new Date(date) : null,
  };
}
