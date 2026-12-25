import { EnvironmentVariables, NodeEnv, validateEnvironment } from './validation';

export interface GithubConfig {
  appId?: string;
  appSlug?: string;
  clientId?: string;
  clientSecret?: string;
  privateKey?: string;
  webhookSecret?: string;
  apiUrl: string;
  webUrl: string;
}

export interface AppConfig {
  nodeEnv: NodeEnv;
  port: number;
  frontendUrl: string;
  trustProxyHops: number;
  databaseUrl: string;
  redisUrl: string;
  queuePrefix: string;
  jwt: { secret: string; expiresInSeconds: number };
  github: GithubConfig;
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
    port: env.PORT,
    frontendUrl: withoutTrailingSlash(env.FRONTEND_URL),
    trustProxyHops: env.TRUST_PROXY_HOPS,
    databaseUrl: env.DATABASE_URL,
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
    },
  };
}

export const configuration = (): AppConfig => toAppConfig(validateEnvironment(process.env));
