import { z } from 'zod';

/** `KEY=` in an env file means the same as leaving the key out. */
const emptyAsUndefined = (value: unknown): unknown => (value === '' ? undefined : value);
const integer = (min: number, max: number, fallback: number) =>
  z.preprocess(emptyAsUndefined, z.coerce.number().int().min(min).max(max).default(fallback));
const optionalText = z.preprocess(emptyAsUndefined, z.string().optional());

/** Hosts that dependency installation may reach. Everything else is refused by the egress proxy. */
export const DEFAULT_REGISTRY_HOSTS = [
  'registry.npmjs.org',
  'pypi.org',
  'files.pythonhosted.org',
  'repo.maven.apache.org',
  'repo1.maven.org',
  'plugins.gradle.org',
  'plugins-artifacts.gradle.org',
];

const environment = z
  .object({
    SANDBOX_HOST: z.preprocess(emptyAsUndefined, z.string().default('127.0.0.1')),
    SANDBOX_PORT: integer(1, 65_535, 4100),
    SANDBOX_TOKEN: z.string('SANDBOX_TOKEN must be set').min(32, 'SANDBOX_TOKEN must be at least 32 characters'),
    SANDBOX_CONCURRENT_RUNS: integer(1, 16, 2),
    SANDBOX_CPUS: z.preprocess(emptyAsUndefined, z.coerce.number().min(0.25).max(64).default(2)),
    SANDBOX_MEMORY_MB: integer(128, 65_536, 2_048),
    SANDBOX_PIDS: integer(32, 4_096, 512),
    SANDBOX_WORKSPACE_MB: integer(64, 32_768, 2_048),
    SANDBOX_STEP_TIMEOUT_SECONDS: integer(5, 3_600, 300),
    SANDBOX_RUN_TIMEOUT_SECONDS: integer(10, 7_200, 900),
    SANDBOX_MAX_ARCHIVE_MB: integer(1, 1_024, 50),
    SANDBOX_MAX_SOURCE_MB: integer(1, 2_048, 250),
    /** For example `runsc`, when gVisor is installed. */
    SANDBOX_RUNTIME: optionalText,
    SANDBOX_IMAGE_PREFIX: z.preprocess(emptyAsUndefined, z.string().default('patchguard/sandbox-')),
    SANDBOX_IMAGE_TAG: z.preprocess(emptyAsUndefined, z.string().default('1')),
    /** `registry`: install from the public registries only, through the egress proxy. `none`: never install. */
    SANDBOX_DEPENDENCY_POLICY: z.preprocess(emptyAsUndefined, z.enum(['none', 'registry']).default('none')),
    SANDBOX_EGRESS_NETWORK: optionalText,
    SANDBOX_EGRESS_PROXY_URL: z.preprocess(emptyAsUndefined, z.url({ protocol: /^http$/ }).optional()),
  })
  .refine(
    (env) => env.SANDBOX_DEPENDENCY_POLICY === 'none' || (env.SANDBOX_EGRESS_NETWORK && env.SANDBOX_EGRESS_PROXY_URL),
    'SANDBOX_DEPENDENCY_POLICY=registry needs SANDBOX_EGRESS_NETWORK and SANDBOX_EGRESS_PROXY_URL',
  );

export interface ContainerLimits {
  cpus: number;
  memoryBytes: number;
  pids: number;
  workspaceMb: number;
  stepTimeoutMs: number;
  runTimeoutMs: number;
}

export interface SandboxConfig {
  host: string;
  port: number;
  token: string;
  concurrentRuns: number;
  limits: ContainerLimits;
  maxArchiveBytes: number;
  maxSourceBytes: number;
  runtime?: string;
  imageOf: (ecosystem: string) => string;
  /** Null when dependencies are never installed. */
  egress: { network: string; proxyUrl: string } | null;
}

const MB = 1024 * 1024;

export function readConfig(raw: Record<string, string | undefined>): SandboxConfig {
  const parsed = environment.safeParse(raw);
  // Only the rules are printed, never the values.
  if (!parsed.success) throw new Error(`Invalid configuration:\n${z.prettifyError(parsed.error)}`);
  const env = parsed.data;
  return {
    host: env.SANDBOX_HOST,
    port: env.SANDBOX_PORT,
    token: env.SANDBOX_TOKEN,
    concurrentRuns: env.SANDBOX_CONCURRENT_RUNS,
    limits: {
      cpus: env.SANDBOX_CPUS,
      memoryBytes: env.SANDBOX_MEMORY_MB * MB,
      pids: env.SANDBOX_PIDS,
      workspaceMb: env.SANDBOX_WORKSPACE_MB,
      stepTimeoutMs: env.SANDBOX_STEP_TIMEOUT_SECONDS * 1_000,
      runTimeoutMs: env.SANDBOX_RUN_TIMEOUT_SECONDS * 1_000,
    },
    maxArchiveBytes: env.SANDBOX_MAX_ARCHIVE_MB * MB,
    maxSourceBytes: env.SANDBOX_MAX_SOURCE_MB * MB,
    runtime: env.SANDBOX_RUNTIME,
    imageOf: (ecosystem) => `${env.SANDBOX_IMAGE_PREFIX}${ecosystem}:${env.SANDBOX_IMAGE_TAG}`,
    egress:
      env.SANDBOX_DEPENDENCY_POLICY === 'registry'
        ? { network: env.SANDBOX_EGRESS_NETWORK!, proxyUrl: env.SANDBOX_EGRESS_PROXY_URL! }
        : null,
  };
}
