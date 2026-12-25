import { Injectable } from '@nestjs/common';
import type { WebhookEvent } from '@prisma/client';
import { GithubEvent } from '../../shared/enums/webhook.enums';
import { PrismaService } from '../../prisma/prisma.service';
import { InstallationsService } from '../github/installations.service';
import { PullRequestSyncService } from '../pull-requests/pull-request-sync.service';
import {
  parseInstallationEvent,
  parseInstallationRepositoriesEvent,
  parsePullRequestEvent,
} from './webhook-payloads';

export type HandlingResult = 'processed' | 'ignored';

/** What each supported event does. Handlers are safe to run more than once. */
@Injectable()
export class WebhookHandlerService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly installations: InstallationsService,
    private readonly pullRequests: PullRequestSyncService,
  ) {}

  async handle({ eventType, payload }: WebhookEvent): Promise<HandlingResult> {
    switch (eventType) {
      case GithubEvent.PullRequest:
        return this.onPullRequest(payload);
      case GithubEvent.Installation:
        return this.onInstallation(payload);
      case GithubEvent.InstallationRepositories:
        return this.onInstallationRepositories(payload);
      default:
        return 'ignored';
    }
  }

  private async onPullRequest(payload: unknown): Promise<HandlingResult> {
    const { number, installationId, githubRepoId } = parsePullRequestEvent(payload);
    const where = { githubRepoId };

    let repository = await this.prisma.repository.findUnique({ where });
    if (repository?.installationId !== installationId) {
      // New to PatchGuard, or moved. The payload may be old, so ask GitHub what is true now.
      await this.installations.syncInstallation(installationId);
      repository = await this.prisma.repository.findUnique({ where });
    }
    if (!repository?.isActive || repository.installationId !== installationId) return 'ignored';

    await this.pullRequests.sync({ ...repository, installationId }, number);
    return 'processed';
  }

  private async onInstallation(payload: unknown): Promise<HandlingResult> {
    const { action, installationId } = parseInstallationEvent(payload);
    if (action === 'deleted') await this.installations.removeInstallation(installationId);
    else await this.installations.syncInstallation(installationId);
    return 'processed';
  }

  private async onInstallationRepositories(payload: unknown): Promise<HandlingResult> {
    const { installationId, addedIds, removedIds } = parseInstallationRepositoriesEvent(payload);
    await this.installations.removeRepositories(installationId, removedIds);
    if (addedIds.length > 0) await this.installations.syncInstallation(installationId, addedIds);
    return 'processed';
  }
}
