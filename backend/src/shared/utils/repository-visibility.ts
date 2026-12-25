import { Prisma, UserRole } from '@prisma/client';
import type { AuthenticatedUser } from '../interfaces/authenticated-user.interface';

/**
 * Limits a query to the repositories this user may see. Every read of
 * repositories, pull requests and reviews has to go through this filter.
 */
export function visibleRepositories(user: AuthenticatedUser): Prisma.RepositoryWhereInput {
  return user.role === UserRole.ADMIN ? {} : { access: { some: { userId: user.id } } };
}
