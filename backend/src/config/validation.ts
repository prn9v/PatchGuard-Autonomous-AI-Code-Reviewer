import { applyDecorators } from '@nestjs/common';
import { plainToInstance, Transform, Type } from 'class-transformer';
import {
  IsEnum,
  IsInt,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  IsUrl,
  Matches,
  Max,
  Min,
  MinLength,
  ValidateIf,
  validateSync,
} from 'class-validator';

export enum NodeEnv {
  Development = 'development',
  Test = 'test',
  Production = 'production',
}

export enum LogFormat {
  Text = 'text',
  Json = 'json',
}

const URL_OPTIONS = { require_tld: false, require_protocol: true };

/** Treats `KEY=` in an env file the same as leaving the key out. */
const EmptyAsUndefined = () =>
  Transform(({ value }: { value: unknown }) => (value === '' ? undefined : value));

const IntegerSetting = (min: number, max: number) =>
  applyDecorators(
    Type(() => Number),
    IsInt(),
    Min(min),
    Max(max),
  );

const PriceSetting = () =>
  applyDecorators(
    Transform(({ value }: { value: unknown }) => (value === '' || value === undefined ? undefined : Number(value))),
    IsOptional(),
    IsNumber(),
    Min(0),
  );

export class EnvironmentVariables {
  @IsEnum(NodeEnv)
  NODE_ENV: NodeEnv = NodeEnv.Development;

  /** JSON in production, text otherwise. */
  @EmptyAsUndefined()
  @IsOptional()
  @IsEnum(LogFormat)
  LOG_FORMAT?: LogFormat;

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

  @IntegerSetting(2, 200)
  DATABASE_POOL_SIZE: number = 10;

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

  /** How often open pull requests are compared with GitHub. 0 relies on webhooks alone. */
  @IntegerSetting(0, 1_440)
  GITHUB_IMPORT_INTERVAL_MINUTES: number = 5;

  @EmptyAsUndefined()
  @IsOptional()
  @IsString()
  GEMINI_API_KEY?: string;

  /** No default: models are retired often, so the choice has to be visible. */
  @ValidateIf((env: EnvironmentVariables) => env.GEMINI_API_KEY !== undefined || env.GEMINI_MODEL !== undefined)
  @EmptyAsUndefined()
  @IsNotEmpty({ message: 'GEMINI_MODEL must be set when GEMINI_API_KEY is set' })
  GEMINI_MODEL?: string;

  @IsUrl(URL_OPTIONS)
  GEMINI_API_URL: string = 'https://generativelanguage.googleapis.com';

  @IntegerSetting(1_000, 600_000)
  GEMINI_TIMEOUT_MS: number = 120_000;

  /** Tries after the first one, for a single request. */
  @IntegerSetting(0, 10)
  GEMINI_MAX_RETRIES: number = 4;

  /** 0 means no limit of our own. Set it to your quota on a small Gemini plan. */
  @IntegerSetting(0, 10_000)
  GEMINI_REQUESTS_PER_MINUTE: number = 0;

  /** Includes the model's thinking tokens. */
  @IntegerSetting(1_024, 65_536)
  GEMINI_MAX_OUTPUT_TOKENS: number = 16_384;

  /** US dollars for a million tokens. Needed only for models that the built-in price list does not know. */
  @PriceSetting()
  GEMINI_INPUT_PRICE?: number;

  @PriceSetting()
  GEMINI_OUTPUT_PRICE?: number;

  @IntegerSetting(1, 10)
  AI_MAX_ITERATIONS: number = 3;

  /** Investigation tasks the planner may create for one review. */
  @IntegerSetting(1, 50)
  AI_MAX_TASKS: number = 10;

  /** How many calls away from the changed function related code is followed. */
  @IntegerSetting(1, 5)
  AI_MAX_EXPLORATION_DEPTH: number = 2;

  /** Unchanged files read from GitHub for one review. */
  @IntegerSetting(0, 300)
  AI_MAX_EXPLORED_FILES: number = 40;

  @IntegerSetting(1, 300)
  AI_MAX_CHANGED_FILES: number = 50;

  @IntegerSetting(1_000, 1_000_000)
  AI_MAX_FILE_BYTES: number = 200_000;

  /** Estimated size of the code sent with one Gemini request. */
  @IntegerSetting(2_000, 500_000)
  AI_MAX_CONTEXT_TOKENS: number = 24_000;

  /** Once a review has used this many tokens, no further investigation starts. */
  @IntegerSetting(10_000, 20_000_000)
  AI_MAX_TOKENS_PER_REVIEW: number = 600_000;

  /** Address of the sandbox service. Without it, findings are reported without being tested. */
  @EmptyAsUndefined()
  @IsOptional()
  @IsUrl(URL_OPTIONS)
  SANDBOX_URL?: string;

  @ValidateIf((env: EnvironmentVariables) => env.SANDBOX_URL !== undefined)
  @IsString({ message: 'SANDBOX_TOKEN must be set when SANDBOX_URL is set' })
  @MinLength(32, { message: 'SANDBOX_TOKEN must be at least 32 characters' })
  SANDBOX_TOKEN?: string;

  /** For one commit, including the time it waits for other runs. */
  @IntegerSetting(30, 7_200)
  SANDBOX_TIMEOUT_SECONDS: number = 1_800;

  @IntegerSetting(1, 500)
  SANDBOX_MAX_ARCHIVE_MB: number = 50;

  /** An approval request that nobody answers for this long expires, and nothing is published. */
  @IntegerSetting(1, 2_160)
  APPROVAL_TIMEOUT_HOURS: number = 168;

  /** Findings below this confidence are published only if a static rule, a test or an edit backs them. */
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  @Max(1)
  PUBLISH_MIN_CONFIDENCE: number = 0.5;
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
