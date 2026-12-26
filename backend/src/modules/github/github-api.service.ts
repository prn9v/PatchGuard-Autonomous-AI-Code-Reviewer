import { Injectable } from '@nestjs/common';
import { GithubAppAuthService } from './github-app-auth.service';
import { GithubHttpService } from './github-http.service';
import type {
  GithubCommitResponse,
  GithubInstallationResponse,
  GithubPullRequestFileResponse,
  GithubPullRequestResponse,
  GithubPullRequestSummary,
  GithubRepositoryResponse,
  GithubTreeResponse,
} from './github.types';

export interface PullRequestRef {
  installationId: bigint;
  /** `owner/name` */
  fullName: string;
  number: number;
}

export type RepositoryRef = Omit<PullRequestRef, 'number'>;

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

  /** Without the details that only `getPullRequest` returns, such as line counts. */
  async listOpenPullRequests(ref: RepositoryRef): Promise<GithubPullRequestSummary[]> {
    // GitHub lists only open pull requests unless asked for others.
    return this.http.paginate(
      `/repos/${ref.fullName}/pulls`,
      await this.options(ref),
      (page: GithubPullRequestSummary[]) => page,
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

  /** All files of a commit, without their contents. */
  async getTree(ref: RepositoryRef, commitSha: string): Promise<GithubTreeResponse> {
    return this.http.json(
      `/repos/${ref.fullName}/git/trees/${commitSha}?recursive=1`,
      await this.options(ref),
    );
  }

  /** The text of one file at one commit. */
  async getFileContent(ref: RepositoryRef, path: string, commitSha: string): Promise<string> {
    const encoded = path.split('/').map(encodeURIComponent).join('/');
    return this.http.text(`/repos/${ref.fullName}/contents/${encoded}?ref=${commitSha}`, {
      ...(await this.options(ref)),
      accept: 'application/vnd.github.raw+json',
    });
  }

  /** Paths that mention a term. GitHub only searches the default branch and allows few searches per minute. */
  async searchCode(ref: RepositoryRef, term: string): Promise<string[]> {
    const query = new URLSearchParams({ q: `"${term}" repo:${ref.fullName}`, per_page: '20' });
    const result = await this.http.json<{ items: { path: string }[] }>(
      `/search/code?${query.toString()}`,
      await this.options(ref),
    );
    return result.items.map(({ path }) => path);
  }

  /** The unified diff of a pull request. */
  async getPullRequestDiff(ref: PullRequestRef): Promise<string> {
    return this.http.text(pullPath(ref), {
      ...(await this.options(ref)),
      accept: 'application/vnd.github.diff',
    });
  }

  private async options({ installationId }: RepositoryRef): Promise<{ token: string }> {
    return { token: await this.auth.getInstallationToken(installationId) };
  }
}

const pullPath = ({ fullName, number }: PullRequestRef): string =>
  `/repos/${fullName}/pulls/${number}`;
