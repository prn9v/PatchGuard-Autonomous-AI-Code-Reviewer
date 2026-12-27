import { MemorySaver } from '@langchain/langgraph';
import { Inject, Injectable } from '@nestjs/common';
import type { AppConfig } from '../../../config/configuration';
import { APP_CONFIG } from '../../../shared/constants/injection-tokens';
import type { AgentContext, InvestigationAgent } from '../../ai/agents/agent';
import { SandboxedVerifierAgent } from '../../ai/agents/sandboxed-verifier.agent';
import { GeminiService } from '../../ai/gemini/gemini.service';
import { TokenMeter } from '../../ai/gemini/token-meter';
import { InvestigationGraph } from '../../ai/graph/investigation.graph';
import type { PatchGuardState, PatchGuardUpdate } from '../../ai/state/patchguard.state';
import type { BenchmarkFixture } from '../benchmark/fixture';
import type { EngineResult, ReviewEngine, UsageListener } from './engine';
import { FIXTURE_REF, readerFor } from './fixture-repository';

/**
 * Runs the graph and the agents that review real pull requests. Only what
 * surrounds them differs: files come from the fixture, and nothing is stored.
 * The graph stops where it would ask a person, so the result is what that
 * person would see. The sandbox is left out, because it never adds or removes a finding.
 */
@Injectable()
export class GeminiEngine implements ReviewEngine {
  constructor(
    private readonly graph: InvestigationGraph,
    private readonly gemini: GeminiService,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  async review(fixture: BenchmarkFixture, signal: AbortSignal, onUsage: UsageListener): Promise<EngineResult> {
    const limits = this.config.investigation;
    const reader = readerFor(fixture, limits);
    let agentSteps = 0;
    let failedSteps = 0;
    let findings: PatchGuardState['verifiedFindings'] = [];

    const run = async (agent: InvestigationAgent, state: PatchGuardState): Promise<PatchGuardUpdate> => {
      if (agent instanceof SandboxedVerifierAgent) return { workflowStatus: 'AWAITING_APPROVAL' };
      signal.throwIfAborted();
      const meter = new TokenMeter();
      const context: AgentContext = {
        pullRequest: fixture.pullRequest,
        ref: FIXTURE_REF,
        reader,
        gemini: this.gemini,
        limits,
        meter,
        signal,
        record: () => Promise.resolve(),
      };
      agentSteps += 1;
      try {
        const { update } = await agent.run(state, context);
        return { ...update, tokenUsage: meter.usage };
      } catch (error) {
        if (!signal.aborted) failedSteps += 1;
        throw error;
      } finally {
        await onUsage(agent.name, meter.calls);
      }
    };

    const graph = this.graph.compile({
      run,
      requestApproval: () => Promise.resolve({ approvalRequestId: fixture.fixtureId }),
      finalize: () => Promise.resolve({ workflowStatus: 'COMPLETED' }),
      maxIterations: limits.maxIterations,
      checkpointer: new MemorySaver(),
    });
    const startedAt = performance.now();
    let error: unknown;
    try {
      const result = await graph.invoke(
        { reviewId: fixture.fixtureId, baseCommitSha: fixture.baseCommit, headCommitSha: fixture.headCommit },
        {
          configurable: { thread_id: fixture.fixtureId },
          signal,
          recursionLimit: 20 + limits.maxIterations * (4 + limits.maxTasks),
        },
      );
      findings = result.verifiedFindings;
    } catch (reason) {
      // Libraries wrap or replace the reason when they are aborted.
      if (signal.aborted) throw signal.reason;
      error = reason;
    }
    return {
      findings: findings.map(({ title, description, impact, category, severity, filePath, lineNumber, endLine, confidence }) => ({
        title,
        description,
        impact,
        category,
        severity,
        filePath,
        lineNumber,
        endLine,
        confidence,
      })),
      latency: performance.now() - startedAt,
      agentSteps,
      failedSteps,
      ...(error === undefined ? {} : { error }),
    };
  }
}
