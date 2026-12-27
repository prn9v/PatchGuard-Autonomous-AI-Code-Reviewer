import { Injectable } from '@nestjs/common';
import { EvaluationEngine, EvaluationRun, FindingCategory, Prisma, UserRole } from '@prisma/client';
import { Paginated } from '../../common/dto/paginated';
import { toSkipTake } from '../../common/dto/pagination-query.dto';
import { PrismaService } from '../../prisma/prisma.service';
import { CacheService } from '../../redis/cache.service';
import type { AuthenticatedUser } from '../../shared/interfaces/authenticated-user.interface';
import { summarizeResults } from '../evaluation/scoring/metrics';
import { resultMetrics, toScoredResult } from '../evaluation/scoring/scored-result';
import type { AccuracyQueryDto, AnalyticsQueryDto, ReviewHistoryQueryDto } from './dto/analytics-query.dto';
import type {
  AccuracyAnalyticsDto,
  AgentLatencyDto,
  BenchmarkSummaryDto,
  CategoryRejectionsDto,
  DailyLatencyDto,
  DailyUsageDto,
  FalsePositivesDto,
  LatencyDto,
  NamedUsageDto,
  OverviewDto,
  RejectionReasonDto,
  ReviewHistoryItemDto,
  SandboxLatencyDto,
  TokenUsageDto,
  UsageDto,
} from './dto/analytics-response.dto';
import { daysOf, type Period, reviewsIn, toPeriod } from './period';

/** New numbers may appear this much later. */
const CACHE_SECONDS = 30;
const MAX_BENCHMARKS = 100;

const SECURITY_CATEGORIES: FindingCategory[] = [
  FindingCategory.SECURITY_VULNERABILITY,
  FindingCategory.MISSING_AUTHENTICATION,
  FindingCategory.MISSING_AUTHORIZATION,
  FindingCategory.SQL_INJECTION,
];

/** One unknown price makes the sum unknown, so that it never looks lower than it is. */
const USAGE = Prisma.sql`
  count(u."id")::int AS "requests",
  coalesce(sum(u."inputTokens"), 0)::float8 AS "inputTokens",
  coalesce(sum(u."outputTokens"), 0)::float8 AS "outputTokens",
  CASE WHEN count(u."id") = count(u."estimatedCost") THEN coalesce(sum(u."estimatedCost"), 0)::float8 END AS "estimatedCost"`;

const ratio = (part: number, whole: number): number | null => (whole === 0 ? null : part / whole);

/** All numbers come from stored reviews and evaluations, limited to the repositories that the user may see. */
@Injectable()
export class AnalyticsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly cache: CacheService,
  ) {}

  overview(user: AuthenticatedUser, query: AnalyticsQueryDto): Promise<OverviewDto> {
    return this.cached('overview', user, query, async (period) => {
      const reviews = reviewsIn(period, user, query.repositoryId);
      const [counts, [usage], benchmark] = await Promise.all([
        this.prisma.$queryRaw<
          (Omit<OverviewDto, 'period' | 'benchmark' | 'totalTokens' | 'estimatedCost' | 'agentFailureRate' | 'testExecutionSuccessRate'> & {
            steps: number;
            failedSteps: number;
            executed: number;
            started: number;
          })[]
        >`
          WITH reviews AS (${reviews}),
          accepted AS (
            SELECT f."id", f."severity", f."category",
              EXISTS (SELECT 1 FROM "VerificationResult" v WHERE v."findingId" = f."id" AND v."kind" = 'FINDING' AND v."status" = 'VERIFIED') AS "verified"
            FROM "Finding" f JOIN reviews r ON r."id" = f."reviewRunId" WHERE f."status" = 'ACCEPTED'
          )
          SELECT
            (SELECT count(DISTINCT "pullRequestId") FROM reviews WHERE "duration" IS NOT NULL)::int AS "pullRequestsReviewed",
            (SELECT count(*) FROM reviews WHERE "duration" IS NOT NULL)::int AS "reviewsFinished",
            (SELECT count(*) FROM reviews WHERE "status" = 'FAILED')::int AS "reviewsFailed",
            (SELECT avg("duration") FROM reviews)::float8 AS "averageReviewTime",
            (SELECT count(*) FROM accepted)::int AS "findings",
            (SELECT count(*) FROM accepted WHERE "severity" = 'CRITICAL' AND "category"::text IN (${Prisma.join(SECURITY_CATEGORIES)}))::int AS "criticalVulnerabilities",
            (SELECT count(*) FROM accepted WHERE "verified")::int AS "verifiedFindings",
            (SELECT count(*) FROM "AgentExecutionLog" l JOIN reviews r ON r."id" = l."reviewRunId")::int AS "steps",
            (SELECT count(*) FROM "AgentExecutionLog" l JOIN reviews r ON r."id" = l."reviewRunId" WHERE l."status" = 'FAILED')::int AS "failedSteps",
            (SELECT count(*) FROM "VerificationRun" v JOIN reviews r ON r."id" = v."reviewRunId" WHERE v."status" = 'COMPLETED')::int AS "executed",
            (SELECT count(*) FROM "VerificationRun" v JOIN reviews r ON r."id" = v."reviewRunId" WHERE v."status" IN ('COMPLETED', 'EXECUTION_FAILED'))::int AS "started"`,
        this.prisma.$queryRaw<UsageDto[]>`
          WITH reviews AS (${reviews}) SELECT ${USAGE} FROM "LLMUsageLog" u JOIN reviews r ON r."id" = u."reviewRunId"`,
        this.latestBenchmark(EvaluationEngine.GEMINI),
      ]);
      const { steps, failedSteps, executed, started, ...rest } = counts[0]!;
      return {
        period,
        ...rest,
        totalTokens: usage!.inputTokens + usage!.outputTokens,
        estimatedCost: usage!.estimatedCost,
        agentFailureRate: ratio(failedSteps, steps),
        testExecutionSuccessRate: ratio(executed, started),
        benchmark: benchmark && toSummary(benchmark),
      };
    });
  }

  /** Not limited by repository: the benchmark is the same for everybody. */
  accuracy(user: AuthenticatedUser, query: AccuracyQueryDto): Promise<AccuracyAnalyticsDto> {
    return this.cached('accuracy', user, query, async (period) => {
      const [latest, history] = await Promise.all([
        this.latestBenchmark(query.engine),
        this.prisma.evaluationRun.findMany({
          where: { ...wholeBenchmark(query.engine), completedAt: { gte: period.from, lt: period.to } },
          orderBy: { completedAt: 'desc' },
          take: MAX_BENCHMARKS,
        }),
      ]);
      const results = latest
        ? await this.prisma.evaluationResult.findMany({ where: { evaluationRunId: latest.id }, orderBy: { fixtureId: 'asc' }, select: resultMetrics })
        : [];
      return {
        period,
        engine: query.engine,
        latest: latest && toSummary(latest),
        history: history.reverse().map(toSummary),
        categories: summarizeResults(results.map(toScoredResult)).categories,
      };
    });
  }

  falsePositives(user: AuthenticatedUser, query: AnalyticsQueryDto): Promise<FalsePositivesDto> {
    return this.cached('false-positives', user, query, async (period) => {
      const reviews = reviewsIn(period, user, query.repositoryId);
      const [groups, [rejected], benchmark] = await Promise.all([
        this.prisma.$queryRaw<{ category: FindingCategory; status: string; reason: string | null; count: number }[]>`
          WITH reviews AS (${reviews})
          SELECT f."category"::text AS "category", f."status"::text AS "status", f."rejectionReason" AS "reason", count(*)::int AS "count"
          FROM "Finding" f JOIN reviews r ON r."id" = f."reviewRunId"
          -- Replaced by a newer version of the same finding.
          WHERE f."status" <> 'CANDIDATE' AND f."rejectionReason" IS DISTINCT FROM 'SUPERSEDED'
          GROUP BY 1, 2, 3`,
        this.prisma.$queryRaw<{ count: number }[]>`
          WITH reviews AS (${reviews})
          SELECT count(DISTINCT r."id")::int AS "count" FROM "ApprovalRequest" a JOIN reviews r ON r."id" = a."reviewRunId" WHERE a."status" = 'REJECTED'`,
        this.latestBenchmark(EvaluationEngine.GEMINI),
      ]);
      const reasons = new Map<string, number>();
      const categories = new Map<FindingCategory, CategoryRejectionsDto>();
      let accepted = 0;
      for (const { category, status, reason, count } of groups) {
        const entry = categories.get(category) ?? { category, accepted: 0, rejected: 0 };
        categories.set(category, entry);
        if (status === 'ACCEPTED') {
          accepted += count;
          entry.accepted += count;
        } else {
          entry.rejected += count;
          reasons.set(reason ?? 'UNKNOWN', (reasons.get(reason ?? 'UNKNOWN') ?? 0) + count);
        }
      }
      const rejectedByPeople = reasons.get('EXCLUDED_BY_PERSON') ?? 0;
      const allRejected = [...reasons.values()].reduce((sum, count) => sum + count, 0);
      const byCount = (a: { count: number }, b: { count: number }) => b.count - a.count;
      return {
        period,
        benchmark: benchmark && toSummary(benchmark),
        accepted,
        rejectedByCritic: allRejected - rejectedByPeople,
        rejectedByPeople,
        dismissalRate: ratio(rejectedByPeople, accepted + rejectedByPeople),
        reviewsRejected: rejected!.count,
        reasons: [...reasons].map(([reason, count]): RejectionReasonDto => ({ reason, count })).sort(byCount),
        categories: [...categories.values()].sort((a, b) => b.accepted + b.rejected - a.accepted - a.rejected),
      };
    });
  }

  latency(user: AuthenticatedUser, query: AnalyticsQueryDto): Promise<LatencyDto> {
    return this.cached('latency', user, query, async (period) => {
      const reviews = reviewsIn(period, user, query.repositoryId);
      const numbers = Prisma.sql`
        count(r."duration")::int AS "reviews",
        avg(r."duration")::float8 AS "average",
        (percentile_disc(0.5) WITHIN GROUP (ORDER BY r."duration"))::float8 AS "p50",
        (percentile_disc(0.95) WITHIN GROUP (ORDER BY r."duration"))::float8 AS "p95"`;
      const [[total], days, agents, [sandbox]] = await Promise.all([
        this.prisma.$queryRaw<Omit<DailyLatencyDto, 'day'>[]>`WITH reviews AS (${reviews}) SELECT ${numbers} FROM reviews r`,
        this.prisma.$queryRaw<DailyLatencyDto[]>`
          WITH reviews AS (${reviews}), days AS (${daysOf(period)})
          SELECT to_char(d."day", 'YYYY-MM-DD') AS "day", ${numbers}
          FROM days d LEFT JOIN reviews r ON (r."startedAt" AT TIME ZONE 'UTC')::date = d."day"
          GROUP BY d."day" ORDER BY d."day"`,
        this.prisma.$queryRaw<AgentLatencyDto[]>`
          WITH reviews AS (${reviews})
          SELECT l."agentName", count(*)::int AS "steps", (count(*) FILTER (WHERE l."status" = 'FAILED'))::int AS "failures",
            avg(l."executionTime")::float8 AS "average",
            (percentile_disc(0.95) WITHIN GROUP (ORDER BY l."executionTime"))::float8 AS "p95"
          FROM "AgentExecutionLog" l JOIN reviews r ON r."id" = l."reviewRunId"
          GROUP BY 1 ORDER BY sum(l."executionTime") DESC`,
        this.prisma.$queryRaw<(Omit<SandboxLatencyDto, 'successRate'> & { executed: number })[]>`
          WITH reviews AS (${reviews})
          SELECT count(*)::int AS "runs", avg(v."duration")::float8 AS "average",
            (percentile_disc(0.95) WITHIN GROUP (ORDER BY v."duration"))::float8 AS "p95",
            coalesce(sum(v."duration"), 0)::float8 AS "total",
            (count(*) FILTER (WHERE v."status" = 'COMPLETED'))::int AS "executed"
          FROM "VerificationRun" v JOIN reviews r ON r."id" = v."reviewRunId"
          WHERE v."status" IN ('COMPLETED', 'EXECUTION_FAILED')`,
      ]);
      const { executed, ...rest } = sandbox!;
      const steps = agents.reduce((sum, agent) => sum + agent.steps, 0);
      const failures = agents.reduce((sum, agent) => sum + agent.failures, 0);
      return { period, ...total!, agentFailureRate: ratio(failures, steps), days, agents, sandbox: { ...rest, successRate: ratio(executed, rest.runs) } };
    });
  }

  tokenUsage(user: AuthenticatedUser, query: AnalyticsQueryDto): Promise<TokenUsageDto> {
    return this.cached('token-usage', user, query, async (period) => {
      const usage = Prisma.sql`reviews AS (${reviewsIn(period, user, query.repositoryId)}),
        usage AS (SELECT u.*, r."startedAt" AS "reviewStartedAt" FROM "LLMUsageLog" u JOIN reviews r ON r."id" = u."reviewRunId")`;
      const by = (column: Prisma.Sql) => this.prisma.$queryRaw<NamedUsageDto[]>`
        WITH ${usage} SELECT ${column} AS "name", ${USAGE} FROM usage u GROUP BY 1 ORDER BY sum(u."inputTokens" + u."outputTokens") DESC`;
      const [[total], days, agents, models, [evaluations]] = await Promise.all([
        this.prisma.$queryRaw<(UsageDto & { reviews: number })[]>`
          WITH ${usage} SELECT ${USAGE}, count(DISTINCT u."reviewRunId")::int AS "reviews" FROM usage u`,
        this.prisma.$queryRaw<DailyUsageDto[]>`
          WITH ${usage}, days AS (${daysOf(period)})
          SELECT to_char(d."day", 'YYYY-MM-DD') AS "day", ${USAGE}
          FROM days d LEFT JOIN usage u ON (u."reviewStartedAt" AT TIME ZONE 'UTC')::date = d."day"
          GROUP BY d."day" ORDER BY d."day"`,
        by(Prisma.sql`u."agentName"`),
        by(Prisma.sql`u."model"`),
        this.prisma.$queryRaw<UsageDto[]>`
          SELECT ${USAGE} FROM "LLMUsageLog" u
          WHERE u."evaluationRunId" IS NOT NULL AND u."createdAt" >= ${period.from} AND u."createdAt" < ${period.to}`,
      ]);
      const { reviews, inputTokens, outputTokens, estimatedCost } = total!;
      return {
        period,
        ...total!,
        averageInputTokens: ratio(inputTokens, reviews),
        averageOutputTokens: ratio(outputTokens, reviews),
        averageCost: estimatedCost === null ? null : ratio(estimatedCost, reviews),
        days,
        agents,
        models,
        evaluations: evaluations!,
      };
    });
  }

  async reviewHistory(user: AuthenticatedUser, query: ReviewHistoryQueryDto): Promise<Paginated<ReviewHistoryItemDto>> {
    const reviews = reviewsIn(toPeriod(query), user, query.repositoryId);
    const status = query.status ? Prisma.sql`WHERE r."status"::text = ${query.status}` : Prisma.empty;
    const order = query.sortOrder === 'asc' ? Prisma.sql`ASC` : Prisma.sql`DESC`;
    const { skip, take } = toSkipTake(query);
    const [items, [count]] = await Promise.all([
      this.prisma.$queryRaw<ReviewHistoryItemDto[]>`
        WITH reviews AS (${reviews}),
        page AS (SELECT r.* FROM reviews r ${status} ORDER BY r."startedAt" ${order}, r."id" LIMIT ${take} OFFSET ${skip})
        SELECT r."id" AS "reviewId", r."status"::text AS "status", r."pullRequestId", pull."prNumber", pull."title",
          repo."fullName" AS "repositoryFullName", r."startedAt", r."duration"::float8 AS "duration",
          f."findings", f."criticalFindings", f."verifiedFindings", l."tokens", l."estimatedCost", s."sandboxTime"
        FROM page r
        JOIN "PullRequest" pull ON pull."id" = r."pullRequestId"
        JOIN "Repository" repo ON repo."id" = pull."repositoryId"
        CROSS JOIN LATERAL (
          SELECT count(*)::int AS "findings", (count(*) FILTER (WHERE f."severity" = 'CRITICAL'))::int AS "criticalFindings",
            (count(*) FILTER (WHERE EXISTS (
              SELECT 1 FROM "VerificationResult" v WHERE v."findingId" = f."id" AND v."kind" = 'FINDING' AND v."status" = 'VERIFIED'
            )))::int AS "verifiedFindings"
          FROM "Finding" f WHERE f."reviewRunId" = r."id" AND f."status" = 'ACCEPTED'
        ) f
        CROSS JOIN LATERAL (
          SELECT coalesce(sum(u."inputTokens" + u."outputTokens"), 0)::float8 AS "tokens",
            CASE WHEN count(*) = count(u."estimatedCost") THEN coalesce(sum(u."estimatedCost"), 0)::float8 END AS "estimatedCost"
          FROM "LLMUsageLog" u WHERE u."reviewRunId" = r."id"
        ) l
        CROSS JOIN LATERAL (
          SELECT sum(v."duration")::float8 AS "sandboxTime" FROM "VerificationRun" v WHERE v."reviewRunId" = r."id"
        ) s
        ORDER BY r."startedAt" ${order}, r."id"`,
      this.prisma.$queryRaw<{ total: number }[]>`WITH reviews AS (${reviews}) SELECT count(*)::int AS "total" FROM reviews r ${status}`,
    ]);
    return new Paginated(items, count!.total, query);
  }

  private latestBenchmark(engine: EvaluationEngine): Promise<EvaluationRun | null> {
    return this.prisma.evaluationRun.findFirst({ where: wholeBenchmark(engine), orderBy: { completedAt: 'desc' } });
  }

  private cached<T>(name: string, user: AuthenticatedUser, query: AnalyticsQueryDto, load: (period: Period) => Promise<T>): Promise<T> {
    const period = toPeriod(query);
    // Admins see the same. Everybody else has a key of their own, because access differs.
    const viewer = user.role === UserRole.ADMIN ? 'admins' : user.id;
    const { from, to, repositoryId, engine } = query as AccuracyQueryDto;
    return this.cache.remember(['analytics', name, viewer, from, to, repositoryId, engine].join('|'), CACHE_SECONDS, () => load(period));
  }
}

/** Runs of single groups are left out, because their numbers cannot be compared with others. */
const wholeBenchmark = (engine: EvaluationEngine): Prisma.EvaluationRunWhereInput => ({
  engine,
  status: 'COMPLETED',
  groups: { isEmpty: true },
  completedAt: { not: null },
});

const toSummary = (run: EvaluationRun): BenchmarkSummaryDto => ({
  evaluationId: run.id,
  engine: run.engine,
  model: run.model,
  datasetVersion: run.datasetVersion,
  totalFixtures: run.totalFixtures,
  precision: run.precision,
  recall: run.recall,
  f1Score: run.f1Score,
  falsePositiveRate: run.falsePositiveRate,
  completedAt: run.completedAt!,
});
