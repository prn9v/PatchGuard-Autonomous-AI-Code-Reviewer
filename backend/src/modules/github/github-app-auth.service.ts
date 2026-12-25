import { Inject, Injectable, ServiceUnavailableException } from '@nestjs/common';
import { sign } from 'jsonwebtoken';
import type { AppConfig } from '../../config/configuration';
import { APP_CONFIG } from '../../shared/constants/injection-tokens';
import { GithubHttpService } from './github-http.service';

interface InstallationToken {
  token: string;
  expiresAt: number;
}

/** Refresh early so that a token cannot expire halfway through a job. */
const EXPIRY_MARGIN_MS = 5 * 60_000;

/**
 * Signs in to GitHub as the app and as its installations. This is unrelated to
 * how people sign in to PatchGuard. Tokens stay in memory and are never stored.
 */
@Injectable()
export class GithubAppAuthService {
  private readonly tokens = new Map<bigint, Promise<InstallationToken>>();

  constructor(
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    private readonly http: GithubHttpService,
  ) {}

  createAppJwt(): string {
    const { appId, privateKey } = this.config.github;
    if (!appId || !privateKey) {
      throw new ServiceUnavailableException('The GitHub App is not configured');
    }
    const now = Math.floor(Date.now() / 1000);
    // GitHub allows at most 10 minutes; the backdated iat absorbs clock drift.
    return sign({ iat: now - 60, exp: now + 9 * 60, iss: appId }, privateKey, {
      algorithm: 'RS256',
    });
  }

  async getInstallationToken(installationId: bigint): Promise<string> {
    const cached = this.tokens.get(installationId);
    if (cached) {
      const { token, expiresAt } = await cached;
      if (expiresAt - EXPIRY_MARGIN_MS > Date.now()) return token;
      if (this.tokens.get(installationId) === cached) this.tokens.delete(installationId);
    }
    // The promise is cached, so parallel jobs share one token request.
    let pending = this.tokens.get(installationId);
    if (!pending) {
      pending = this.requestToken(installationId);
      this.tokens.set(installationId, pending);
      pending.catch(() => this.tokens.delete(installationId));
    }
    return (await pending).token;
  }

  forgetInstallation(installationId: bigint): void {
    this.tokens.delete(installationId);
  }

  private async requestToken(installationId: bigint): Promise<InstallationToken> {
    const response = await this.http.json<{ token: string; expires_at: string }>(
      `/app/installations/${installationId}/access_tokens`,
      { method: 'POST', token: this.createAppJwt() },
    );
    return { token: response.token, expiresAt: Date.parse(response.expires_at) };
  }
}
