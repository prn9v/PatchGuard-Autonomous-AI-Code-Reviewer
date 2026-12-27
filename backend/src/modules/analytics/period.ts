import { BadRequestException } from '@nestjs/common';
import { Prisma, UserRole } from '@prisma/client';
import type { AuthenticatedUser } from '../../shared/interfaces/authenticated-user.interface';

const DAY_MS = 24 * 3600 * 1_000;
const DEFAULT_DAYS = 30;
const MAX_DAYS = 366;

export interface Period {
  from: Date;
  to: Date;
}

export function toPeriod({ from, to }: { from?: string; to?: string }, now = new Date()): Period {
  const end = to ? new Date(to) : now;
  const start = from ? new Date(from) : new Date(end.getTime() - DEFAULT_DAYS * DAY_MS);
  if (start >= end) throw new BadRequestException('The start of the period has to be before its end');
  if (end.getTime() - start.getTime() > MAX_DAYS * DAY_MS) {
    throw new BadRequestException(`The period can cover at most ${MAX_DAYS} days`);
  }
  return { from: start, to: end };
}

/** SQL twin of `visibleRepositories`, for a query with the table "Repository" as `repo`. */
export function visibleRepository(user: AuthenticatedUser, repositoryId?: string): Prisma.Sql {
  const one = repositoryId ? Prisma.sql`AND repo."id" = ${repositoryId}::uuid` : Prisma.empty;
  if (user.role === UserRole.ADMIN) return Prisma.sql`TRUE ${one}`;
  return Prisma.sql`EXISTS (
    SELECT 1 FROM "RepositoryAccess" access WHERE access."repositoryId" = repo."id" AND access."userId" = ${user.id}::uuid
  ) ${one}`;
}

/** The reviews that this user may see and that started in the period. */
export const reviewsIn = ({ from, to }: Period, user: AuthenticatedUser, repositoryId?: string): Prisma.Sql => Prisma.sql`
  SELECT r.*,
    CASE WHEN r."status" IN ('COMPLETED', 'AWAITING_APPROVAL') THEN
      -- Until PatchGuard first asked a person, because what follows is that person's time.
      extract(epoch FROM coalesce(
        (SELECT min(a."createdAt") FROM "ApprovalRequest" a WHERE a."reviewRunId" = r."id" AND a."createdAt" >= r."startedAt"),
        r."completedAt"
      ) - r."startedAt") * 1000
    END AS "duration"
  FROM "ReviewRun" r
  JOIN "PullRequest" pull ON pull."id" = r."pullRequestId"
  JOIN "Repository" repo ON repo."id" = pull."repositoryId"
  WHERE r."startedAt" >= ${from} AND r."startedAt" < ${to} AND ${visibleRepository(user, repositoryId)}`;

/** Every day of the period (UTC), also those on which nothing happened. */
export const daysOf = ({ from, to }: Period): Prisma.Sql => Prisma.sql`
  SELECT day::date AS "day" FROM generate_series(
    date_trunc('day', ${from}::timestamptz AT TIME ZONE 'UTC'),
    (${to}::timestamptz - interval '1 millisecond') AT TIME ZONE 'UTC',
    interval '1 day'
  ) day`;
