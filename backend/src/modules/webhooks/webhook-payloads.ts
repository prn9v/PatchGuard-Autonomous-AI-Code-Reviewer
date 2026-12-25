export interface PullRequestEventPayload {
  number: number;
  installationId: bigint;
  githubRepoId: bigint;
}

export interface InstallationEventPayload {
  action: string;
  installationId: bigint;
}

export interface InstallationRepositoriesEventPayload extends InstallationEventPayload {
  addedIds: number[];
  removedIds: number[];
}

/** The payload lacks something GitHub always sends. Retrying cannot fix it. */
export class InvalidPayloadError extends Error {
  constructor(path: string) {
    super(`Webhook payload has no valid "${path}"`);
    this.name = 'InvalidPayloadError';
  }
}

export function parsePullRequestEvent(payload: unknown): PullRequestEventPayload {
  return {
    number: integer(payload, 'number'),
    installationId: BigInt(integer(payload, 'installation.id')),
    githubRepoId: BigInt(integer(payload, 'repository.id')),
  };
}

export function parseInstallationEvent(payload: unknown): InstallationEventPayload {
  return {
    action: text(payload, 'action'),
    installationId: BigInt(integer(payload, 'installation.id')),
  };
}

export function parseInstallationRepositoriesEvent(
  payload: unknown,
): InstallationRepositoriesEventPayload {
  return {
    ...parseInstallationEvent(payload),
    addedIds: ids(payload, 'repositories_added'),
    removedIds: ids(payload, 'repositories_removed'),
  };
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function read(payload: unknown, path: string): unknown {
  return path
    .split('.')
    .reduce<unknown>((value, key) => (isRecord(value) ? value[key] : undefined), payload);
}

function integer(payload: unknown, path: string): number {
  const value = read(payload, path);
  if (typeof value !== 'number' || !Number.isSafeInteger(value)) throw new InvalidPayloadError(path);
  return value;
}

function text(payload: unknown, path: string): string {
  const value = read(payload, path);
  if (typeof value !== 'string' || value === '') throw new InvalidPayloadError(path);
  return value;
}

function ids(payload: unknown, path: string): number[] {
  const value = read(payload, path);
  if (!Array.isArray(value)) throw new InvalidPayloadError(path);
  return value.map((item) => integer(item, 'id'));
}
