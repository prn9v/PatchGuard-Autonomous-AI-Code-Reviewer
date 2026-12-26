import type { RunRequest, RunResult, RunState, RunView } from './contract';
import { SourceError } from './errors';
import { errorMessage, log } from './log';

/** Long enough for the API to come back after a restart. */
const KEEP_RESULTS_MS = 15 * 60_000;
const MAX_KNOWN_RUNS = 100;

interface Run {
  request: RunRequest;
  state: RunState;
  result: RunResult | null;
  error: string | null;
  abort: AbortController;
  touchedAt: number;
}

type Execute = (request: RunRequest, archive: Buffer, signal: AbortSignal) => Promise<RunResult>;

/** Runs that this process knows about. They are lost with it, and the API then starts a new one. */
export class RunRegistry {
  private readonly runs = new Map<string, Run>();
  private readonly waiting: (() => void)[] = [];
  private active = 0;

  constructor(
    private readonly execute: Execute,
    private readonly concurrentRuns: number,
  ) {}

  /** False when the id is taken or there are too many runs. */
  create(request: RunRequest): boolean {
    this.forgetOld();
    if (this.runs.has(request.id) || this.runs.size >= MAX_KNOWN_RUNS) return false;
    this.runs.set(request.id, {
      request,
      state: 'WAITING_FOR_SOURCE',
      result: null,
      error: null,
      abort: new AbortController(),
      touchedAt: Date.now(),
    });
    return true;
  }

  view(id: string): RunView | null {
    const run = this.runs.get(id);
    return run ? { id, state: run.state, result: run.result, error: run.error } : null;
  }

  /** False when the run does not wait for a source. */
  start(id: string, archive: Buffer): boolean {
    const run = this.runs.get(id);
    if (run?.state !== 'WAITING_FOR_SOURCE') return false;
    run.state = 'QUEUED';
    void this.process(id, run, archive);
    return true;
  }

  /** Stops the run and forgets it. Its containers are removed in the background. */
  remove(id: string): boolean {
    const run = this.runs.get(id);
    run?.abort.abort();
    return this.runs.delete(id);
  }

  stopAll(): void {
    for (const id of this.runs.keys()) this.remove(id);
  }

  private async process(id: string, run: Run, archive: Buffer): Promise<void> {
    await this.acquire();
    const startedAt = Date.now();
    try {
      run.abort.signal.throwIfAborted();
      run.state = 'RUNNING';
      log('info', 'run_started', { runId: id, commitSha: run.request.commitSha });
      run.result = await this.execute(run.request, archive, run.abort.signal);
      run.state = 'FINISHED';
      log('info', 'run_finished', { runId: id, durationMs: Date.now() - startedAt, projects: run.result.projects.length });
    } catch (error) {
      run.state = 'FAILED';
      run.error = error instanceof SourceError ? error.message : 'The sandbox could not run this commit.';
      if (!run.abort.signal.aborted) log('error', 'run_failed', { runId: id, reason: errorMessage(error) });
    } finally {
      run.touchedAt = Date.now();
      this.release();
    }
  }

  private async acquire(): Promise<void> {
    if (this.active < this.concurrentRuns) this.active += 1;
    else await new Promise<void>((resolve) => this.waiting.push(resolve));
  }

  private release(): void {
    const next = this.waiting.shift();
    if (next) next();
    else this.active -= 1;
  }

  private forgetOld(): void {
    for (const [id, { state, touchedAt }] of this.runs) {
      const idle = state !== 'QUEUED' && state !== 'RUNNING';
      if (idle && Date.now() - touchedAt > KEEP_RESULTS_MS) this.runs.delete(id);
    }
  }
}
