import {
  BadGatewayException,
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  Logger,
  ServiceUnavailableException,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import type { AppConfig } from '../../config/configuration';
import { PrismaService } from '../../prisma/prisma.service';
import { GITHUB_STATE_AUDIENCE } from '../../shared/constants/auth';
import { APP_CONFIG } from '../../shared/constants/injection-tokens';
import type { AuthenticatedUser } from '../../shared/interfaces/authenticated-user.interface';
import { isUniqueViolation } from '../../shared/utils/prisma-errors';
import { visibleRepositories } from '../../shared/utils/repository-visibility';
import type { ConnectGithubDto } from './dto/connect-github.dto';
import type {
  GithubConnectionDto,
  GithubConnectUrlsDto,
  GithubStatusDto,
} from './dto/github-responses.dto';
import { GithubApiError } from './github-api.error';
import { GithubUserApiService } from './github-user-api.service';
import { InstallationsService } from './installations.service';

const STATE_LIFETIME_SECONDS = 15 * 60;
const CALLBACK_PATH = '/settings/github/callback';

/**
 * Links a PatchGuard user to GitHub. An installation id in a callback URL can be
 * forged, so access is based only on what GitHub reports for the signed-in person.
 */
@Injectable()
export class GithubConnectionService {
  private readonly logger = new Logger(GithubConnectionService.name);

  constructor(
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    private readonly prisma: PrismaService,
    private readonly jwt: JwtService,
    private readonly userApi: GithubUserApiService,
    private readonly installations: InstallationsService,
  ) {}

  async status(user: AuthenticatedUser): Promise<GithubStatusDto> {
    const visible = visibleRepositories(user);
    const [account, installations] = await Promise.all([
      this.prisma.user.findUnique({ where: { id: user.id }, select: { githubUserId: true } }),
      this.prisma.githubInstallation.findMany({
        where: { repositories: { some: visible } },
        orderBy: { accountLogin: 'asc' },
        include: { _count: { select: { repositories: { where: visible } } } },
      }),
    ]);
    return {
      configured: this.isConfigured(),
      connected: Boolean(account?.githubUserId),
      installations: installations.map((installation) => ({
        installationId: installation.installationId.toString(),
        accountLogin: installation.accountLogin,
        accountType: installation.accountType,
        suspended: installation.suspendedAt !== null,
        repositoryCount: installation._count.repositories,
      })),
    };
  }

  async connectUrls(user: AuthenticatedUser): Promise<GithubConnectUrlsDto> {
    const { appSlug, clientId, webUrl } = this.config.github;
    if (!this.isConfigured() || !appSlug || !clientId) {
      throw new ServiceUnavailableException('The GitHub App is not configured');
    }
    const state = await this.jwt.signAsync(
      { sub: user.id },
      { audience: GITHUB_STATE_AUDIENCE, expiresIn: STATE_LIFETIME_SECONDS },
    );
    const authorize = new URLSearchParams({
      client_id: clientId,
      redirect_uri: `${this.config.frontendUrl}${CALLBACK_PATH}`,
      state,
    });
    return {
      installUrl: `${webUrl}/apps/${appSlug}/installations/new?${new URLSearchParams({ state })}`,
      authorizeUrl: `${webUrl}/login/oauth/authorize?${authorize}`,
    };
  }

  async connect(user: AuthenticatedUser, { code, state }: ConnectGithubDto): Promise<GithubConnectionDto> {
    await this.verifyState(user, state);
    try {
      return await this.importAccess(user, await this.userApi.exchangeCode(code));
    } catch (error) {
      if (!(error instanceof GithubApiError)) throw error;
      this.logger.warn(error.message);
      throw new BadGatewayException('GitHub could not be reached. Please try again.');
    }
  }

  private async importAccess(user: AuthenticatedUser, token: string): Promise<GithubConnectionDto> {
    const githubUser = await this.userApi.getUser(token);
    await this.linkAccount(user.id, githubUser);

    const repositoryIds: string[] = [];
    for (const installation of await this.userApi.listInstallations(token)) {
      await this.installations.upsertInstallation(installation);
      if (installation.suspended_at) continue;
      const repositories = await this.userApi.listInstallationRepositories(token, installation.id);
      for (const source of repositories) {
        const { id } = await this.installations.upsertRepository(BigInt(installation.id), source);
        repositoryIds.push(id);
      }
    }

    // Replace rather than add, so that access lost on GitHub is also lost here.
    await this.prisma.$transaction([
      this.prisma.repositoryAccess.deleteMany({
        where: { userId: user.id, repositoryId: { notIn: repositoryIds } },
      }),
      this.prisma.repositoryAccess.createMany({
        data: repositoryIds.map((repositoryId) => ({ userId: user.id, repositoryId })),
        skipDuplicates: true,
      }),
    ]);
    return { githubLogin: githubUser.login, repositoryCount: repositoryIds.length };
  }

  private async linkAccount(userId: string, github: { id: number; avatar_url: string }): Promise<void> {
    try {
      await this.prisma.user.update({
        where: { id: userId },
        data: { githubUserId: BigInt(github.id), avatarUrl: github.avatar_url },
      });
    } catch (error) {
      if (isUniqueViolation(error)) {
        throw new ConflictException('This GitHub account is linked to another PatchGuard user');
      }
      throw error;
    }
  }

  private async verifyState(user: AuthenticatedUser, state: string): Promise<void> {
    const payload = await this.jwt
      .verifyAsync<{ sub: string }>(state, { audience: GITHUB_STATE_AUDIENCE })
      .catch(() => null);
    if (payload?.sub !== user.id) {
      throw new BadRequestException('This GitHub link has expired. Please connect again.');
    }
  }

  private isConfigured(): boolean {
    const { appId, appSlug, clientId, clientSecret, privateKey, webhookSecret } = this.config.github;
    return Boolean(appId && appSlug && clientId && clientSecret && privateKey && webhookSecret);
  }
}
