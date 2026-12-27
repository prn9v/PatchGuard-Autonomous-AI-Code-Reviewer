import { Injectable, Logger, ServiceUnavailableException } from '@nestjs/common';
import { UserRole } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import type { AuthenticatedUser } from '../../shared/interfaces/authenticated-user.interface';
import { errorMessage } from '../../shared/utils/errors';
import { GithubApiError } from '../github/github-api.error';
import { GithubApiService, type RepositoryRef } from '../github/github-api.service';

const NOT_ALLOWED = 'Only people with write access to the repository on GitHub can decide.';
const NOT_LINKED = 'Connect your GitHub account first. PatchGuard checks there whether you can write to the repository.';
const CACHE_MS = 60_000;

/**
 * Seeing a review needs read access. Deciding about it speaks for the project,
 * so it needs write access on GitHub, as GitHub reports it at that moment.
 */
@Injectable()
export class ReviewPermissionService {
  private readonly logger = new Logger(ReviewPermissionService.name);
  private readonly known = new Map<string, { reason: string | null; until: number }>();

  constructor(
    private readonly prisma: PrismaService,
    private readonly github: GithubApiService,
  ) {}

  /** Null when the person may decide, otherwise the reason why not. */
  async check(user: AuthenticatedUser, ref: RepositoryRef): Promise<string | null> {
    if (user.role === UserRole.ADMIN) return null;
    const { githubUserId } = await this.prisma.user.findUniqueOrThrow({ where: { id: user.id }, select: { githubUserId: true } });
    if (githubUserId === null) return NOT_LINKED;
    try {
      const permission = await this.github.getPermission(ref, githubUserId);
      return permission === 'admin' || permission === 'write' ? null : NOT_ALLOWED;
    } catch (error) {
      if (!(error instanceof GithubApiError)) throw error;
      if (error.status === 404) return NOT_ALLOWED;
      this.logger.warn(`Could not check a permission: ${errorMessage(error)}`);
      throw new ServiceUnavailableException('GitHub did not answer, so your permission could not be checked. Try again.');
    }
  }

  /** For showing buttons. Decisions themselves always use `check`. */
  async hint(user: AuthenticatedUser, ref: RepositoryRef): Promise<string | null> {
    const key = `${user.id} ${ref.fullName}`;
    const known = this.known.get(key);
    if (known && known.until > Date.now()) return known.reason;
    const reason = await this.check(user, ref).catch((error: unknown) => {
      if (error instanceof ServiceUnavailableException) return error.message;
      throw error;
    });
    if (this.known.size > 1_000) this.known.clear();
    this.known.set(key, { reason, until: Date.now() + CACHE_MS });
    return reason;
  }
}
