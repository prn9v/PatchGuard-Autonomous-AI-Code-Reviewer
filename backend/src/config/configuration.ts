import { EnvironmentVariables, LogFormat, NodeEnv, validateEnvironment } from './validation';

export interface GithubConfig {
  appId?: string;
  appSlug?: string;
  clientId?: string;
  clientSecret?: string;
  privateKey?: string;
  webhookSecret?: string;
  apiUrl: string;
  webUrl: string;
  /** 0 turns the regular import off. */
  importIntervalMinutes: number;
}

export interface GeminiConfig {
  apiKey?: string;
  model?: string;
  apiUrl: string;
  timeoutMs: number;
  maxRetries: number;
  requestsPerMinute: number;
  maxOutputTokens: number;
  /** US dollars for a million tokens. Both together replace the built-in price list. */
  inputPrice?: number;
  outputPrice?: number;
}

/** Limits that keep one review from growing without bound. */
export interface InvestigationLimits {
  maxIterations: number;
  maxTasks: number;
  maxDepth: number;
  maxExploredFiles: number;
  maxChangedFiles: number;
  maxFileBytes: number;
  maxContextTokens: number;
  maxTokensPerReview: number;
}

export interface SandboxConfig {
  /** Undefined turns verification off. */
  url?: string;
  token?: string;
  timeoutMs: number;
  maxArchiveBytes: number;
}

export interface PublishingConfig {
  approvalTimeoutMs: number;
  minConfidence: number;
}

export interface AppConfig {
  nodeEnv: NodeEnv;
  logFormat: LogFormat;
  port: number;
  frontendUrl: string;
  trustProxyHops: number;
  databaseUrl: string;
  /** Connections of the application. LangGraph's checkpoints use up to 5 more. */
  databasePoolSize: number;
  redisUrl: string;
  queuePrefix: string;
  jwt: { secret: string; expiresInSeconds: number };
  github: GithubConfig;
  gemini: GeminiConfig;
  investigation: InvestigationLimits;
  sandbox: SandboxConfig;
  publishing: PublishingConfig;
}

export function decodePrivateKey(value: string | undefined): string | undefined {
  if (!value) return undefined;
  const pem = value.includes('-----BEGIN') ? value : Buffer.from(value, 'base64').toString('utf8');
  return pem.replace(/\\n/g, '\n').trim();
}

const withoutTrailingSlash = (url: string): string => url.replace(/\/+$/, '');

export function toAppConfig(env: EnvironmentVariables): AppConfig {
  return {
    nodeEnv: env.NODE_ENV,
    logFormat: env.LOG_FORMAT ?? (env.NODE_ENV === NodeEnv.Production ? LogFormat.Json : LogFormat.Text),
    port: env.PORT,
    frontendUrl: withoutTrailingSlash(env.FRONTEND_URL),
    trustProxyHops: env.TRUST_PROXY_HOPS,
    databaseUrl: env.DATABASE_URL,
    databasePoolSize: env.DATABASE_POOL_SIZE,
    redisUrl: env.REDIS_URL,
    queuePrefix: env.QUEUE_PREFIX,
    jwt: { secret: env.JWT_SECRET, expiresInSeconds: env.JWT_EXPIRES_IN_SECONDS },
    github: {
      appId: env.GITHUB_APP_ID,
      appSlug: env.GITHUB_APP_SLUG,
      clientId: env.GITHUB_APP_CLIENT_ID,
      clientSecret: env.GITHUB_APP_CLIENT_SECRET,
      privateKey: decodePrivateKey(env.GITHUB_APP_PRIVATE_KEY),
      webhookSecret: env.GITHUB_WEBHOOK_SECRET,
      apiUrl: withoutTrailingSlash(env.GITHUB_API_URL),
      webUrl: withoutTrailingSlash(env.GITHUB_WEB_URL),
      importIntervalMinutes: env.GITHUB_IMPORT_INTERVAL_MINUTES,
    },
    gemini: {
      apiKey: env.GEMINI_API_KEY,
      model: env.GEMINI_MODEL,
      apiUrl: withoutTrailingSlash(env.GEMINI_API_URL),
      timeoutMs: env.GEMINI_TIMEOUT_MS,
      maxRetries: env.GEMINI_MAX_RETRIES,
      requestsPerMinute: env.GEMINI_REQUESTS_PER_MINUTE,
      maxOutputTokens: env.GEMINI_MAX_OUTPUT_TOKENS,
      inputPrice: env.GEMINI_INPUT_PRICE,
      outputPrice: env.GEMINI_OUTPUT_PRICE,
    },
    investigation: {
      maxIterations: env.AI_MAX_ITERATIONS,
      maxTasks: env.AI_MAX_TASKS,
      maxDepth: env.AI_MAX_EXPLORATION_DEPTH,
      maxExploredFiles: env.AI_MAX_EXPLORED_FILES,
      maxChangedFiles: env.AI_MAX_CHANGED_FILES,
      maxFileBytes: env.AI_MAX_FILE_BYTES,
      maxContextTokens: env.AI_MAX_CONTEXT_TOKENS,
      maxTokensPerReview: env.AI_MAX_TOKENS_PER_REVIEW,
    },
    sandbox: {
      url: env.SANDBOX_URL && withoutTrailingSlash(env.SANDBOX_URL),
      token: env.SANDBOX_TOKEN,
      timeoutMs: env.SANDBOX_TIMEOUT_SECONDS * 1_000,
      maxArchiveBytes: env.SANDBOX_MAX_ARCHIVE_MB * 1024 * 1024,
    },
    publishing: {
      approvalTimeoutMs: env.APPROVAL_TIMEOUT_HOURS * 3_600_000,
      minConfidence: env.PUBLISH_MIN_CONFIDENCE,
    },
  };
}

export const configuration = (): AppConfig => toAppConfig(validateEnvironment(process.env));
