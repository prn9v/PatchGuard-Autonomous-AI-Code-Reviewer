import type {
  GithubInstallationResponse,
  GithubPullRequestResponse,
  GithubRepositoryResponse,
} from '../../src/modules/github/github.types';
import type { FakeGithub } from './fake-github';
import { CHANGED_FILES, FILES } from './payment-repo';

export const INSTALLATION_ID = 501;

export const installation: GithubInstallationResponse = {
  id: INSTALLATION_ID,
  account: { id: 9001, login: 'acme', type: 'Organization' },
  suspended_at: null,
};

export const repository = (id: number, name: string): GithubRepositoryResponse => ({
  id,
  name,
  full_name: `acme/${name}`,
  default_branch: 'main',
  owner: { login: 'acme' },
});

export function pullRequest(
  repo: GithubRepositoryResponse,
  number: number,
  overrides: Partial<GithubPullRequestResponse> = {},
): GithubPullRequestResponse {
  return {
    id: repo.id * 1_000 + number,
    number,
    title: `Change ${number}`,
    body: 'Why this change is needed',
    state: 'open',
    merged: false,
    html_url: `https://github.com/${repo.full_name}/pull/${number}`,
    user: { login: 'octo-dev', avatar_url: 'https://avatars.githubusercontent.com/u/1' },
    head: { ref: `feature-${number}`, sha: sha('a') },
    base: { ref: 'main', sha: sha('0'), repo },
    additions: 12,
    deletions: 3,
    changed_files: 1,
    commits: 1,
    created_at: '2026-12-01T10:00:00Z',
    updated_at: '2026-12-01T10:00:00Z',
    ...overrides,
  };
}

export const sha = (character: string): string => character.repeat(40);

/** A pull request on top of real file contents, so that it can be investigated. */
export function addReviewablePullRequest(github: FakeGithub, pull: GithubPullRequestResponse): void {
  addPullRequest(github, pull);
  github.pulls.get(`${pull.base.repo.full_name}#${pull.number}`)!.files = CHANGED_FILES;
  github.contents.set(pull.base.repo.full_name, FILES);
}

export function addPullRequest(github: FakeGithub, pull: GithubPullRequestResponse, fileCount = 1): void {
  github.pulls.set(`${pull.base.repo.full_name}#${pull.number}`, {
    pull: { ...pull, changed_files: fileCount },
    files: Array.from({ length: fileCount }, (_, index) => ({
      filename: `src/file-${String(index).padStart(3, '0')}.ts`,
      status: 'modified',
      additions: 12,
      deletions: 3,
      changes: 15,
      patch: '@@ -1 +1 @@\n-old\n+new',
    })),
    commits: [
      {
        sha: pull.head.sha,
        commit: { message: 'Change things', author: { name: 'Octo' }, committer: { date: pull.updated_at } },
        author: { login: 'octo-dev' },
      },
    ],
  });
}
