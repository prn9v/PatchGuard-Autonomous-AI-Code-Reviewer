import { plainToInstance, Transform, Type } from 'class-transformer';
import {
  IsEnum,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUrl,
  Matches,
  Max,
  Min,
  MinLength,
  validateSync,
} from 'class-validator';

export enum NodeEnv {
  Development = 'development',
  Test = 'test',
  Production = 'production',
}

const URL_OPTIONS = { require_tld: false, require_protocol: true };

/** Treats `KEY=` in an env file the same as leaving the key out. */
const EmptyAsUndefined = () =>
  Transform(({ value }: { value: unknown }) => (value === '' ? undefined : value));

export class EnvironmentVariables {
  @IsEnum(NodeEnv)
  NODE_ENV: NodeEnv = NodeEnv.Development;

  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(65535)
  PORT: number = 4000;

  /** Public address of the frontend: allowed CORS origin and GitHub callback base. */
  @IsUrl(URL_OPTIONS)
  FRONTEND_URL: string = 'http://localhost:3000';

  /** Number of reverse proxies in front of the API whose X-Forwarded-For is trusted. */
  @Type(() => Number)
  @IsInt()
  @Min(0)
  TRUST_PROXY_HOPS: number = 0;

  @Matches(/^postgres(ql)?:\/\//, { message: 'DATABASE_URL must be a postgresql:// URL' })
  DATABASE_URL!: string;

  @Matches(/^rediss?:\/\//, { message: 'REDIS_URL must be a redis:// URL' })
  REDIS_URL!: string;

  @IsString()
  @IsNotEmpty()
  QUEUE_PREFIX: string = 'patchguard';

  @IsString()
  @MinLength(32, { message: 'JWT_SECRET must be at least 32 characters' })
  JWT_SECRET!: string;

  @Type(() => Number)
  @IsInt()
  @Min(60)
  JWT_EXPIRES_IN_SECONDS: number = 28800;

  @EmptyAsUndefined()
  @IsOptional()
  @Matches(/^\d+$/, { message: 'GITHUB_APP_ID must be numeric' })
  GITHUB_APP_ID?: string;

  @EmptyAsUndefined()
  @IsOptional()
  @IsString()
  GITHUB_APP_SLUG?: string;

  @EmptyAsUndefined()
  @IsOptional()
  @IsString()
  GITHUB_APP_CLIENT_ID?: string;

  @EmptyAsUndefined()
  @IsOptional()
  @IsString()
  GITHUB_APP_CLIENT_SECRET?: string;

  /** PEM text (with literal \n allowed) or the whole PEM encoded as base64. */
  @EmptyAsUndefined()
  @IsOptional()
  @IsString()
  GITHUB_APP_PRIVATE_KEY?: string;

  @EmptyAsUndefined()
  @IsOptional()
  @IsString()
  @MinLength(16, { message: 'GITHUB_WEBHOOK_SECRET must be at least 16 characters' })
  GITHUB_WEBHOOK_SECRET?: string;

  @IsUrl(URL_OPTIONS)
  GITHUB_API_URL: string = 'https://api.github.com';

  @IsUrl(URL_OPTIONS)
  GITHUB_WEB_URL: string = 'https://github.com';
}

export function validateEnvironment(raw: Record<string, unknown>): EnvironmentVariables {
  const env = plainToInstance(EnvironmentVariables, raw, { exposeDefaultValues: true });
  const errors = validateSync(env, { skipMissingProperties: false });
  if (errors.length > 0) {
    // Only the rule is printed, never the value, because these are secrets.
    const problems = errors.flatMap((error) => Object.values(error.constraints ?? {}));
    throw new Error(`Invalid environment configuration:\n- ${problems.join('\n- ')}`);
  }
  return env;
}
