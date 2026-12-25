/** Values of the X-GitHub-Event header. */
export const GithubEvent = {
  Ping: 'ping',
  PullRequest: 'pull_request',
  Installation: 'installation',
  InstallationRepositories: 'installation_repositories',
} as const;

/** Every event and action that PatchGuard acts on. Anything else is acknowledged and dropped. */
export const SUPPORTED_ACTIONS: ReadonlyMap<string, ReadonlySet<string>> = new Map<string, ReadonlySet<string>>([
  [GithubEvent.PullRequest, new Set(['opened', 'synchronize', 'reopened', 'closed'])],
  [GithubEvent.Installation, new Set(['created', 'deleted', 'suspend', 'unsuspend'])],
  [GithubEvent.InstallationRepositories, new Set(['added', 'removed'])],
]);
