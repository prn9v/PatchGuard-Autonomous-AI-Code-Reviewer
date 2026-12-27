import { Injectable, Logger } from '@nestjs/common';
import { BugGroup, EvaluationEngine, EvaluationResultStatus, EvaluationRun, EvaluationStatus, Prisma } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { errorMessage } from '../../shared/utils/errors';
import { GeminiError } from '../ai/gemini/gemini.error';
import { GeminiService } from '../ai/gemini/gemini.service';
import { LlmUsageService } from '../ai/gemini/llm-usage.service';
import { type GeminiCall, TokenMeter } from '../ai/gemini/token-meter';
import { type Benchmark, type BenchmarkFixture, loadBenchmark } from './benchmark/fixture';
import { GeminiEngine } from './engines/gemini.engine';
import { StaticRulesEngine } from './engines/static-rules.engine';
import { EvaluationStoppedError, InvalidEvaluationError } from './evaluation.errors';
import { MatchJudge, REQUIRED_ACCURACY } from './scoring/match-judge';
import { type Judge, matchFindings } from './scoring/matcher';
import { accuracyOf, summarizeResults } from './scoring/metrics';
import { resultMetrics, toScoredResult } from './scoring/scored-result';

const STOP_CHECK_MS = 2_000;
const JUDGE = 'match_judge';

export const selectFixtures = ({ fixtures }: Benchmark, groups: BugGroup[]): BenchmarkFixture[] =>
  groups.length === 0 ? fixtures : fixtures.filter(({ group }) => groups.includes(group));

/** Reviews the fixtures of a run one after the other. Finished fixtures are kept, so an interrupted run continues. */
@Injectable()
export class EvaluationRunner {
  private readonly logger = new Logger(EvaluationRunner.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly geminiEngine: GeminiEngine,
    private readonly staticRules: StaticRulesEngine,
    private readonly gemini: GeminiService,
    private readonly judge: MatchJudge,
    private readonly usage: LlmUsageService,
  ) {}

  async run(id: string, shutdown: AbortSignal): Promise<void> {
    const active = { id, status: { in: [EvaluationStatus.PENDING, EvaluationStatus.RUNNING] } };
    const { count } = await this.prisma.evaluationRun.updateMany({ where: active, data: { status: EvaluationStatus.RUNNING } });
    if (count === 0) return;
    await this.prisma.evaluationRun.updateMany({ where: { id, startedAt: null }, data: { startedAt: new Date() } });

    const stop = new AbortController();
    const signal = AbortSignal.any([shutdown, stop.signal]);
    const watch = setInterval(() => {
      this.prisma.evaluationRun.count({ where: active }).then(
        (found) => {
          if (found === 0) stop.abort(new EvaluationStoppedError());
        },
        () => undefined, // The database is briefly away.
      );
    }, STOP_CHECK_MS);
    try {
      await this.evaluate(await this.prisma.evaluationRun.findUniqueOrThrow({ where: { id } }), signal);
    } catch (error) {
      if (signal.aborted) throw signal.reason;
      throw error;
    } finally {
      clearInterval(watch);
    }
  }

  async fail(id: string, reason: string): Promise<void> {
    await this.prisma.evaluationRun.updateMany({
      where: { id, status: { in: [EvaluationStatus.PENDING, EvaluationStatus.RUNNING] } },
      data: { status: EvaluationStatus.FAILED, failureReason: reason.slice(0, 1_000), completedAt: new Date() },
    });
  }

  private async evaluate(run: EvaluationRun, signal: AbortSignal): Promise<void> {
    const benchmark = loadBenchmark();
    if (benchmark.version !== run.datasetVersion) {
      throw new InvalidEvaluationError('The benchmark changed while this evaluation was running. Start a new one.');
    }
    if (run.engine === EvaluationEngine.GEMINI && run.model !== this.gemini.model) {
      throw new InvalidEvaluationError('The configured Gemini model changed while this evaluation was running. Start a new one.');
    }
    const finished = await this.prisma.evaluationResult.findMany({ where: { evaluationRunId: run.id }, select: { fixtureId: true } });
    const done = new Set(finished.map(({ fixtureId }) => fixtureId));
    const judge = await this.judgeFor(run, signal);
    for (const fixture of selectFixtures(benchmark, run.groups)) {
      if (done.has(fixture.fixtureId)) continue;
      signal.throwIfAborted();
      await this.evaluateFixture(run, fixture, judge, signal);
    }
    await this.complete(run.id);
  }

  /** Undefined when only the deterministic rules decide. */
  private async judgeFor({ id, judgeEnabled, judgeAccuracy }: EvaluationRun, signal: AbortSignal): Promise<Judge | undefined> {
    if (!judgeEnabled) return undefined;
    let accuracy = judgeAccuracy;
    if (accuracy === null) {
      accuracy = await this.metered(id, (meter) => this.judge.calibrate(meter, signal));
      await this.prisma.evaluationRun.update({ where: { id }, data: { judgeAccuracy: accuracy } });
    }
    if (accuracy < REQUIRED_ACCURACY) {
      this.logger.warn(`Evaluation ${id}: the judge answered only ${Math.round(accuracy * 100)} % of the labelled pairs correctly, so it is not used`);
      return undefined;
    }
    return (finding, expected) => this.metered(id, (meter) => this.judge.isSame(finding, expected, meter, signal));
  }

  private async metered<T>(evaluationRunId: string, ask: (meter: TokenMeter) => Promise<T>): Promise<T> {
    const meter = new TokenMeter();
    try {
      return await ask(meter);
    } finally {
      await this.usage.record(meter.calls, { evaluationRunId, agentName: JUDGE });
    }
  }

  private async evaluateFixture(run: EvaluationRun, fixture: BenchmarkFixture, judge: Judge | undefined, signal: AbortSignal): Promise<void> {
    const calls: GeminiCall[] = [];
    const engine = run.engine === EvaluationEngine.GEMINI ? this.geminiEngine : this.staticRules;
    const review = await engine.review(fixture, signal, async (agentName, made) => {
      calls.push(...made);
      await this.usage.record(made, { evaluationRunId: run.id, agentName });
    });
    if (review.error !== undefined) {
      // The other fixtures would end the same way: a wrong key, no quota left, or a limit that lasts longer.
      if (review.error instanceof GeminiError && (!review.error.retryable || review.error.kind === 'RATE_LIMITED')) throw review.error;
      this.logger.warn(`Evaluation ${run.id}: ${fixture.fixtureId} failed: ${errorMessage(review.error)}`);
    }

    const failed = review.error !== undefined;
    const match = await matchFindings(failed ? [] : review.findings, fixture.expectedFindings, judge);
    const { truePositives, falsePositives, falseNegatives } = match;
    const counts = failed ? { truePositives: 0, falsePositives: 0, falseNegatives: 0 } : { truePositives, falsePositives, falseNegatives };
    const inputTokens = calls.reduce((sum, call) => sum + call.inputTokens, 0);
    const outputTokens = calls.reduce((sum, call) => sum + call.outputTokens, 0);
    signal.throwIfAborted();
    await this.prisma.$transaction([
      this.prisma.evaluationResult.create({
        data: {
          evaluationRunId: run.id,
          fixtureId: fixture.fixtureId,
          title: fixture.title,
          group: fixture.group,
          bugCategory: fixture.injectedBugCategory,
          language: fixture.repositoryLanguage,
          isCleanPR: fixture.isCleanPR,
          status: failed ? EvaluationResultStatus.FAILED : EvaluationResultStatus.COMPLETED,
          failureReason: failed ? safeReason(review.error) : null,
          passed: !failed && falsePositives === 0 && falseNegatives === 0,
          ...counts,
          ...(failed ? {} : accuracyOf(counts)),
          duplicates: match.duplicates,
          judgedMatches: match.judgedMatches,
          latency: Math.round(review.latency),
          inputTokens,
          outputTokens,
          tokenUsage: inputTokens + outputTokens,
          estimatedCost: this.usage.costOf(calls),
          agentSteps: review.agentSteps,
          failedSteps: review.failedSteps,
          expected: fixture.expectedFindings.map(({ concepts: _concepts, alsoAccepted: _alsoAccepted, ...expected }) => ({
            ...expected,
            found: !failed && !match.missed.includes(expected.id),
          })),
          findings: match.findings as unknown as Prisma.InputJsonValue,
        },
      }),
      this.prisma.evaluationRun.update({ where: { id: run.id }, data: { completedFixtures: { increment: 1 } } }),
    ]);
  }

  private async complete(id: string): Promise<void> {
    const results = await this.prisma.evaluationResult.findMany({ where: { evaluationRunId: id }, select: resultMetrics });
    const { precision, recall, f1Score, falsePositiveRate, measuredFixtures } = summarizeResults(results.map(toScoredResult));
    if (measuredFixtures === 0) return this.fail(id, 'No pull request of the benchmark could be reviewed.');
    await this.prisma.evaluationRun.updateMany({
      where: { id, status: EvaluationStatus.RUNNING },
      data: { status: EvaluationStatus.COMPLETED, completedAt: new Date(), precision, recall, f1Score, falsePositiveRate },
    });
  }
}

/** Messages of Gemini errors are written for people. Others can contain anything. */
const safeReason = (error: unknown): string => (error instanceof GeminiError ? error.message : 'The review stopped because of an internal error.');
