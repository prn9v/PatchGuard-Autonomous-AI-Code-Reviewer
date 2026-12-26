import { Inject, Injectable } from '@nestjs/common';
import type { AppConfig } from '../../config/configuration';
import { APP_CONFIG } from '../../shared/constants/injection-tokens';
import { errorMessage } from '../../shared/utils/errors';
import { GithubApiError } from './github-api.error';

const REQUEST_TIMEOUT_MS = 20_000;
const PAGE_SIZE = 100;
const JSON_MEDIA_TYPE = 'application/vnd.github+json';

interface RequestOptions {
  token: string;
  method?: 'GET' | 'POST';
  accept?: string;
  /** Sent as JSON. */
  body?: object;
  timeoutMs?: number;
  signal?: AbortSignal;
}

/** Thin wrapper around fetch for the GitHub REST API. */
@Injectable()
export class GithubHttpService {
  constructor(@Inject(APP_CONFIG) private readonly config: AppConfig) {}

  async json<T>(path: string, options: RequestOptions): Promise<T> {
    const response = await this.send(path, options);
    return (await response.json()) as T;
  }

  async text(path: string, options: RequestOptions): Promise<string> {
    return (await this.send(path, options)).text();
  }

  /** A download that is given up as soon as it exceeds the limit. */
  async bytes(path: string, options: RequestOptions, maxBytes: number): Promise<Buffer> {
    const response = await this.send(path, options);
    const chunks: Buffer[] = [];
    let size = 0;
    try {
      for await (const chunk of response.body ?? []) {
        size += (chunk as Uint8Array).length;
        // Leaving the loop cancels the download.
        if (size > maxBytes) break;
        chunks.push(Buffer.from(chunk as Uint8Array));
      }
    } catch (error) {
      throw new GithubApiError(`GitHub GET ${path} was interrupted: ${errorMessage(error)}`, undefined, true);
    }
    if (size > maxBytes) throw new GithubApiError(`GitHub GET ${path} is larger than ${maxBytes} bytes`, 413, false);
    return Buffer.concat(chunks);
  }

  /** Follows pages until GitHub stops returning a `next` link. */
  async paginate<TPage, TItem>(
    path: string,
    options: RequestOptions,
    select: (page: TPage) => TItem[],
  ): Promise<TItem[]> {
    const items: TItem[] = [];
    for (let page = 1; ; page += 1) {
      const response = await this.send(`${path}?per_page=${PAGE_SIZE}&page=${page}`, options);
      items.push(...select((await response.json()) as TPage));
      if (!response.headers.get('link')?.includes('rel="next"')) return items;
    }
  }

  private async send(path: string, options: RequestOptions): Promise<Response> {
    const { token, method = 'GET', accept = JSON_MEDIA_TYPE, body, timeoutMs = REQUEST_TIMEOUT_MS, signal } = options;
    const timeout = AbortSignal.timeout(timeoutMs);
    const pathname = path.split('?')[0] ?? path;
    let response: Response;
    try {
      response = await fetch(`${this.config.github.apiUrl}${path}`, {
        method,
        headers: {
          Accept: accept,
          Authorization: `Bearer ${token}`,
          'User-Agent': 'PatchGuard',
          'X-GitHub-Api-Version': '2022-11-28',
          ...(body ? { 'Content-Type': 'application/json' } : {}),
        },
        body: body && JSON.stringify(body),
        signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
      });
    } catch (error) {
      const reason = errorMessage(error);
      throw new GithubApiError(`GitHub ${method} ${pathname} failed: ${reason}`, undefined, true);
    }
    if (!response.ok) throw GithubApiError.fromResponse(method, pathname, response);
    return response;
  }
}
