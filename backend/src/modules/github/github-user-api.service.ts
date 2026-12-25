import { BadRequestException, Inject, Injectable, ServiceUnavailableException } from '@nestjs/common';
import type { AppConfig } from '../../config/configuration';
import { APP_CONFIG } from '../../shared/constants/injection-tokens';
import { errorMessage } from '../../shared/utils/errors';
import { GithubApiError } from './github-api.error';
import { GithubHttpService } from './github-http.service';
import type {
  GithubInstallationResponse,
  GithubRepositoryResponse,
  GithubUserResponse,
} from './github.types';

/** Reads GitHub on behalf of a person, to learn which repositories they may see. */
@Injectable()
export class GithubUserApiService {
  constructor(
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    private readonly http: GithubHttpService,
  ) {}

  /** The returned token is used for one connection and then dropped. */
  async exchangeCode(code: string): Promise<string> {
    const { clientId, clientSecret, webUrl } = this.config.github;
    if (!clientId || !clientSecret) {
      throw new ServiceUnavailableException('The GitHub App is not configured');
    }
    let response: Response;
    try {
      response = await fetch(`${webUrl}/login/oauth/access_token`, {
        method: 'POST',
        headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
        body: JSON.stringify({ client_id: clientId, client_secret: clientSecret, code }),
        signal: AbortSignal.timeout(20_000),
      });
    } catch (error) {
      throw new GithubApiError(`GitHub sign-in failed: ${errorMessage(error)}`, undefined, true);
    }
    if (!response.ok) {
      throw GithubApiError.fromResponse('POST', '/login/oauth/access_token', response);
    }
    // GitHub reports a bad or expired code with status 200 and an `error` field.
    const result = (await response.json()) as { access_token?: string };
    if (!result.access_token) {
      throw new BadRequestException('GitHub rejected the authorization code. Please connect again.');
    }
    return result.access_token;
  }

  getUser(token: string): Promise<GithubUserResponse> {
    return this.http.json('/user', { token });
  }

  listInstallations(token: string): Promise<GithubInstallationResponse[]> {
    return this.http.paginate(
      '/user/installations',
      { token },
      (page: { installations: GithubInstallationResponse[] }) => page.installations,
    );
  }

  /** Only the repositories that this person can read, not all of the installation's. */
  listInstallationRepositories(token: string, installationId: number): Promise<GithubRepositoryResponse[]> {
    return this.http.paginate(
      `/user/installations/${installationId}/repositories`,
      { token },
      (page: { repositories: GithubRepositoryResponse[] }) => page.repositories,
    );
  }
}
