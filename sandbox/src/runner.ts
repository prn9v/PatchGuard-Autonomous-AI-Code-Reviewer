import type Docker from 'dockerode';
import type { SandboxConfig } from './config';
import type { Issue, ProjectResult, RunRequest, RunResult, StepOutcome, StepResult, TestCase } from './contract';
import { type ExecResult, Sandbox } from './docker/sandbox';
import { log } from './log';
import { planProjects } from './projects/detect';
import { isBelow } from './projects/paths';
import { type PlannedStep, type ProjectPlan, SRC } from './projects/plan';
import { parseReport } from './reports/parse';
import { pack, readSourceArchive, type SourceTree } from './source-archive';

const MAX_TESTS = 300;
const MAX_ISSUES = 200;
const IMPORTANCE = { FAILED: 0, PASSED: 1, SKIPPED: 2 } as const;

/** Takes one commit from archive to results. Knows nothing about findings or people. */
export class Runner {
  constructor(
    private readonly docker: Docker,
    private readonly config: SandboxConfig,
  ) {}

  async run(request: RunRequest, archive: Buffer, signal: AbortSignal): Promise<RunResult> {
    const tree = await readSourceArchive(archive, request.commitSha, this.config.maxSourceBytes);
    const { plans, notes } = planProjects(tree, request, {
      mayInstall: this.config.egress !== null,
      proxyUrl: this.config.egress?.proxyUrl ?? null,
    });
    const deadline = Date.now() + this.config.limits.runTimeoutMs;
    const projects: ProjectResult[] = [];
    for (const [index, plan] of plans.entries()) {
      projects.push(await this.runProject(request, plan, tree, index, deadline, signal));
    }
    return { commitSha: request.commitSha, projects, notes };
  }

  private async runProject(
    request: RunRequest,
    plan: ProjectPlan,
    tree: SourceTree,
    index: number,
    deadline: number,
    signal: AbortSignal,
  ): Promise<ProjectResult> {
    const { ecosystem, root, environment } = plan;
    const result: ProjectResult = { ecosystem, root, environment, notes: [...plan.notes], steps: [] };
    if (plan.steps.length === 0) return result;

    const sandbox = await Sandbox.create(this.docker, this.config, this.config.imageOf(ecosystem), request.id, index);
    try {
      const manifests = plan.manifests.flatMap((path) => {
        const entry = tree.get(path);
        return entry ? [[`src/${path}`, entry] as [string, typeof entry]] : [];
      });
      await sandbox.put(await pack([...manifests, ...plan.generated], ['src', 'deps', 'reports']), 'work');

      let checkedOut = false;
      for (const step of plan.steps) {
        const remaining = deadline - Date.now();
        if (remaining <= 0) {
          result.notes.push(`${step.tool} did not run, because the time for this run was used up.`);
          continue;
        }
        const timeoutMs = Math.min(remaining, this.config.limits.stepTimeoutMs);
        if (step.kind !== 'install' && !checkedOut) {
          // The source arrives after installation, so nothing with network access ever sees it.
          await sandbox.put(await pack(tree), 'source');
          const copied = await sandbox.checkout(timeoutMs, signal);
          if (copied.exitCode !== 0) {
            result.notes.push('The source does not fit into the sandbox.');
            break;
          }
          checkedOut = true;
        }
        const done = await this.runStep(sandbox, step, plan, request, timeoutMs, signal);
        result.steps.push(done);
        log('info', 'step_finished', {
          runId: request.id,
          tool: step.tool,
          outcome: done.outcome,
          exitCode: done.exitCode,
          durationMs: done.durationMs,
        });
        if (step.kind === 'install' && done.outcome !== 'PASSED') {
          result.notes.push('The dependencies could not be installed, so nothing else was run.');
          break;
        }
      }
    } finally {
      await sandbox.destroy();
    }
    return result;
  }

  private async runStep(
    sandbox: Sandbox,
    step: PlannedStep,
    plan: ProjectPlan,
    request: RunRequest,
    timeoutMs: number,
    signal: AbortSignal,
  ): Promise<StepResult> {
    const { egress } = this.config;
    const executed = await sandbox.exec(
      {
        command: step.command,
        cwd: step.cwd === '' ? SRC : `${SRC}/${step.cwd}`,
        env: step.env,
        network: step.kind === 'install' && egress ? { name: egress.network, proxyUrl: egress.proxyUrl } : undefined,
        timeoutMs,
      },
      signal,
    );
    const contents = !step.report ? [] : step.report.path === 'stdout' ? [executed.stdout] : await sandbox.read(step.report.path);
    const { tests, issues } = step.report ? parseReport(step.report.format, contents, plan.root) : { tests: [], issues: [] };
    const changed = new Set(request.changedFiles);
    const cases = step.kind === 'test' && !step.report ? [wholeSuite(step, executed)] : tests;
    return {
      kind: step.kind,
      tool: step.tool,
      command: step.command,
      outcome: outcomeOf(step, executed, cases, contents.length > 0),
      exitCode: executed.exitCode,
      durationMs: executed.durationMs,
      stdout: executed.stdout,
      stderr: executed.stderr,
      tests: [...cases].sort((a, b) => IMPORTANCE[a.status] - IMPORTANCE[b.status]).slice(0, MAX_TESTS),
      testCount: cases.length,
      issues: issues.filter(({ file }) => changed.has(file) && isBelow(plan.root, file)).slice(0, MAX_ISSUES) satisfies Issue[],
    };
  }
}

/** A script without a report has only one result: its exit code. */
const wholeSuite = ({ tool }: PlannedStep, { exitCode, stderr, stdout }: ExecResult): TestCase => ({
  name: tool,
  file: null,
  status: exitCode === 0 ? 'PASSED' : 'FAILED',
  message: exitCode === 0 ? null : (stderr.trim() || stdout.trim()).slice(-4_000) || null,
});

function outcomeOf(step: PlannedStep, executed: ExecResult, tests: TestCase[], reported: boolean): StepOutcome {
  if (executed.timedOut) return 'TIMEOUT';
  if (executed.outOfMemory) return 'OUT_OF_MEMORY';
  if (step.kind === 'install') return executed.exitCode === 0 ? 'PASSED' : 'ERROR';
  if (step.kind === 'test') {
    if (tests.some(({ status }) => status === 'FAILED')) return 'FAILED';
    // An error without a failed test means that the tests never ran, or not all of them.
    return executed.exitCode === 0 ? 'PASSED' : 'ERROR';
  }
  if (executed.exitCode === 0) return 'PASSED';
  return reported ? 'FAILED' : 'ERROR';
}
