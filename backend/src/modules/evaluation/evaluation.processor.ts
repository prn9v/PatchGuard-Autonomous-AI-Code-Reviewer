import { InjectQueue, Processor, WorkerHost } from '@nestjs/bullmq';
import { Logger, OnApplicationBootstrap, OnModuleDestroy } from '@nestjs/common';
import { EvaluationStatus } from '@prisma/client';
import { DelayedError, Job, Queue, UnrecoverableError } from 'bullmq';
import { runJobInContext } from '../../common/logging/request-context';
import { PrismaService } from '../../prisma/prisma.service';
import { EVALUATION_QUEUE, RECOVER_EVALUATIONS_JOB } from '../../shared/constants/evaluations';
import { errorMessage } from '../../shared/utils/errors';
import { GeminiError } from '../ai/gemini/gemini.error';
import { WorkerShutdownError } from '../ai/review.errors';
import { type EvaluationJobData, EvaluationQueueService } from './evaluation-queue.service';
import { EvaluationRunner } from './evaluation-runner.service';
import { EvaluationStoppedError, InvalidEvaluationError } from './evaluation.errors';

const RECOVERY_INTERVAL_MS = 60_000;
const RESUME_DELAY_MS = 1_000;
const RATE_LIMIT_WAIT_MS = 60_000;
const MAX_RATE_LIMIT_WAITS = 30;

/** Runs one evaluation at a time, so that it never takes all of the Gemini requests from the reviews. */
@Processor(EVALUATION_QUEUE, { concurrency: 1 })
export class EvaluationProcessor extends WorkerHost implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = new Logger(EvaluationProcessor.name);
  private readonly shutdown = new AbortController();

  constructor(
    @InjectQueue(EVALUATION_QUEUE) private readonly queue: Queue,
    private readonly runner: EvaluationRunner,
    private readonly evaluations: EvaluationQueueService,
    private readonly prisma: PrismaService,
  ) {
    super();
  }

  onApplicationBootstrap(): void {
    // Not awaited: the API must be able to start while Redis is down.
    this.queue
      .upsertJobScheduler(
        RECOVER_EVALUATIONS_JOB,
        { every: RECOVERY_INTERVAL_MS },
        { name: RECOVER_EVALUATIONS_JOB, opts: { removeOnComplete: true, removeOnFail: 10 } },
      )
      .catch((error: unknown) => this.logger.error(`Could not schedule evaluation recovery: ${errorMessage(error)}`));
  }

  async onModuleDestroy(): Promise<void> {
    this.shutdown.abort(new WorkerShutdownError());
    await this.worker.close();
  }

  async process(job: Job<EvaluationJobData>, token?: string): Promise<void> {
    await runJobInContext(job, () => this.handle(job, token));
  }

  private async handle(job: Job<EvaluationJobData>, token?: string): Promise<void> {
    if (job.name === RECOVER_EVALUATIONS_JOB) return this.recover();
    const { evaluationId, rateLimitWaits = 0 } = job.data;
    try {
      await this.runner.run(evaluationId, this.shutdown.signal);
    } catch (error) {
      if (error instanceof EvaluationStoppedError) return;
      if (error instanceof WorkerShutdownError) {
        await job.moveToDelayed(Date.now() + RESUME_DELAY_MS, token);
        throw new DelayedError();
      }
      if (error instanceof GeminiError && error.kind === 'RATE_LIMITED' && rateLimitWaits < MAX_RATE_LIMIT_WAITS) {
        await job.updateData({ ...job.data, rateLimitWaits: rateLimitWaits + 1 });
        await job.moveToDelayed(Date.now() + Math.max(error.retryAfterMs ?? 0, RATE_LIMIT_WAIT_MS), token);
        throw new DelayedError();
      }
      const permanent = error instanceof GeminiError || error instanceof InvalidEvaluationError;
      if (permanent || job.attemptsMade + 1 >= (job.opts.attempts ?? 1)) {
        await this.runner.fail(evaluationId, permanent ? error.message : 'The evaluation stopped because of an internal error.');
      }
      this.logger.warn(`Evaluation ${evaluationId} was interrupted: ${errorMessage(error)}`);
      throw permanent ? new UnrecoverableError(error.message) : error;
    }
  }

  /** Queues evaluations whose job was lost. Those with a live job are left alone, because the job id is the evaluation id. */
  private async recover(): Promise<void> {
    const runs = await this.prisma.evaluationRun.findMany({
      where: { status: { in: [EvaluationStatus.PENDING, EvaluationStatus.RUNNING] } },
      select: { id: true },
    });
    for (const { id } of runs) await this.evaluations.enqueue(id);
  }
}
