import { Injectable } from '@nestjs/common';
import { GithubAppAuthService } from './github-app-auth.service';
import { GithubHttpService } from './github-http.service';
import type {
  GithubCommitResponse,
  GithubInstallationResponse,
  GithubPullRequestFileResponse,
  GithubPullRequestResponse,
  GithubRepositoryResponse,
} from './github.types';

export interface PullRequestRef {
  installationId: bigint;
  /** `owner/name` */
  fullName: string;
  number: number;
}

/** Everything PatchGuard reads from GitHub as an installed app. */
@Injectable()
export class GithubApiService {
  constructor(
    private readonly auth: GithubAppAuthService,
    private readonly http: GithubHttpService,
  ) {}

  getInstallation(installationId: bigint): Promise<GithubInstallationResponse> {
    return this.http.json(`/app/installations/${installationId}`, {
      token: this.auth.createAppJwt(),
    });
  }

  async listInstallationRepositories(installationId: bigint): Promise<GithubRepositoryResponse[]> {
    const token = await this.auth.getInstallationToken(installationId);
    return this.http.paginate(
      '/installation/repositories',
      { token },
      (page: { repositories: GithubRepositoryResponse[] }) => page.repositories,
    );
  }

  async getPullRequest(ref: PullRequestRef): Promise<GithubPullRequestResponse> {
    return this.http.json(pullPath(ref), await this.options(ref));
  }

  /** GitHub returns at most 3,000 files. */
  async listPullRequestFiles(ref: PullRequestRef): Promise<GithubPullRequestFileResponse[]> {
    return this.http.paginate(
      `${pullPath(ref)}/files`,
      await this.options(ref),
      (page: GithubPullRequestFileResponse[]) => page,
    );
  }

  /** GitHub returns at most 250 commits. */
  async listPullRequestCommits(ref: PullRequestRef): Promise<GithubCommitResponse[]> {
    return this.http.paginate(
      `${pullPath(ref)}/commits`,
      await this.options(ref),
      (page: GithubCommitResponse[]) => page,
    );
  }

  /** The unified diff. Phase 2 passes it to the investigation engine. */
  async getPullRequestDiff(ref: PullRequestRef): Promise<string> {
    return this.http.text(pullPath(ref), {
      ...(await this.options(ref)),
      accept: 'application/vnd.github.diff',
    });
  }

  private async options({ installationId }: PullRequestRef): Promise<{ token: string }> {
    return { token: await this.auth.getInstallationToken(installationId) };
  }
}

const pullPath = ({ fullName, number }: PullRequestRef): string =>
  `/repos/${fullName}/pulls/${number}`;
