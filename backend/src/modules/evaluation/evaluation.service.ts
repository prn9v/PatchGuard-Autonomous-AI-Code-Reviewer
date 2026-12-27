import { ConflictException, Injectable, NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import { EvaluationEngine, EvaluationStatus, Prisma } from '@prisma/client';
import { Paginated } from '../../common/dto/paginated';
import { toSkipTake } from '../../common/dto/pagination-query.dto';
import { PrismaService } from '../../prisma/prisma.service';
import type { AuthenticatedUser } from '../../shared/interfaces/authenticated-user.interface';
import { GeminiService } from '../ai/gemini/gemini.service';
import { loadBenchmark } from './benchmark/fixture';
import type { ListEvaluationResultsDto, ListEvaluationsDto, RunEvaluationDto } from './dto/evaluation-query.dto';
import { BenchmarkDto, EvaluationDetailDto, EvaluationResultDto, EvaluationRunDto } from './dto/evaluation-response.dto';
import { EvaluationQueueService } from './evaluation-queue.service';
import { selectFixtures } from './evaluation-runner.service';
import { summarizeResults } from './scoring/metrics';
import { resultMetrics, toScoredResult } from './scoring/scored-result';

const ACTIVE: EvaluationStatus[] = [EvaluationStatus.PENDING, EvaluationStatus.RUNNING];
/** Any constant that nothing else in this database locks. */
const START_LOCK = 7_204_001;

@Injectable()
export class EvaluationService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly queue: EvaluationQueueService,
    private readonly gemini: GeminiService,
  ) {}

  dataset(): BenchmarkDto {
    return BenchmarkDto.from(loadBenchmark(), this.gemini.configured, this.gemini.model);
  }

  /** Queues an evaluation. Only one can be active, because each one can use many Gemini requests. */
  async start(user: AuthenticatedUser, { engine, groups, useJudge }: RunEvaluationDto): Promise<EvaluationRunDto> {
    const usesGemini = engine === EvaluationEngine.GEMINI;
    if ((usesGemini || useJudge) && !this.gemini.configured) {
      throw new ServiceUnavailableException('Gemini is not configured on this server');
    }
    const benchmark = loadBenchmark();
    const run = await this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(${START_LOCK})`;
      if (await tx.evaluationRun.count({ where: { status: { in: ACTIVE } } })) {
        throw new ConflictException('Another evaluation is running. Wait for it or cancel it first.');
      }
      return tx.evaluationRun.create({
        data: {
          benchmarkName: benchmark.name,
          datasetVersion: benchmark.version,
          engine,
          model: usesGemini ? this.gemini.model : null,
          groups,
          judgeEnabled: useJudge,
          totalFixtures: selectFixtures(benchmark, groups).length,
          requestedById: user.id,
        },
      });
    });
    try {
      await this.queue.enqueue(run.id);
    } catch {
      throw new ServiceUnavailableException('The evaluation queue is not available. The evaluation will start later.');
    }
    return EvaluationRunDto.from(run, 0);
  }

  async cancel(id: string): Promise<EvaluationDetailDto> {
    await this.find(id);
    const { count } = await this.prisma.evaluationRun.updateMany({
      where: { id, status: { in: ACTIVE } },
      data: { status: EvaluationStatus.CANCELLED, completedAt: new Date() },
    });
    if (count === 0) throw new ConflictException('This evaluation has already finished');
    return this.get(id);
  }

  async list(query: ListEvaluationsDto): Promise<Paginated<EvaluationRunDto>> {
    const where: Prisma.EvaluationRunWhereInput = { status: query.status, engine: query.engine };
    const [runs, total] = await this.prisma.$transaction([
      this.prisma.evaluationRun.findMany({ where, orderBy: [{ createdAt: query.sortOrder }, { id: 'asc' }], ...toSkipTake(query) }),
      this.prisma.evaluationRun.count({ where }),
    ]);
    const passed = await this.prisma.evaluationResult.groupBy({
      by: ['evaluationRunId'],
      where: { passed: true, evaluationRunId: { in: runs.map(({ id }) => id) } },
      _count: true,
    });
    const passedOf = new Map(passed.map(({ evaluationRunId, _count }) => [evaluationRunId, _count]));
    return new Paginated(runs.map((run) => EvaluationRunDto.from(run, passedOf.get(run.id) ?? 0)), total, query);
  }

  async get(id: string): Promise<EvaluationDetailDto> {
    const run = await this.find(id);
    const results = await this.prisma.evaluationResult.findMany({
      where: { evaluationRunId: id },
      orderBy: { fixtureId: 'asc' },
      select: resultMetrics,
    });
    const metrics = summarizeResults(results.map(toScoredResult));
    return { ...EvaluationRunDto.from(run, metrics.passedFixtures), metrics };
  }

  async results(id: string, query: ListEvaluationResultsDto): Promise<Paginated<EvaluationResultDto>> {
    await this.find(id);
    const where: Prisma.EvaluationResultWhereInput = { evaluationRunId: id, group: query.group, passed: query.passed };
    const [results, total] = await this.prisma.$transaction([
      this.prisma.evaluationResult.findMany({ where, orderBy: { fixtureId: query.sortOrder }, ...toSkipTake(query) }),
      this.prisma.evaluationResult.count({ where }),
    ]);
    return new Paginated(results.map(EvaluationResultDto.from), total, query);
  }

  private async find(id: string) {
    const run = await this.prisma.evaluationRun.findUnique({ where: { id } });
    if (!run) throw new NotFoundException('Evaluation not found');
    return run;
  }
}
