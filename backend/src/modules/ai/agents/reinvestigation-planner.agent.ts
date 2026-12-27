import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { ReviewEvent } from '../../../shared/constants/reviews';
import type { FindingState, InvestigationTaskState } from '../state/investigation.types';
import type { PatchGuardState } from '../state/patchguard.state';
import { type AgentContext, type AgentResult, type InvestigationAgent, usedTokens } from './agent';
import { saveTasks, updateFindings } from './task-records';

/** Starts another round for the findings that a person doubts, with their note as a hint. The others stay as they are. */
@Injectable()
export class ReinvestigationPlannerAgent implements InvestigationAgent {
  readonly name = 'Reinvestigation Planner';

  run(state: PatchGuardState, { limits }: AgentContext): Promise<AgentResult> {
    const { decision, iterationCount } = state;
    const { note, findingIds }: { note: string; findingIds: string[] } =
      decision?.action === 'REINVESTIGATE' ? decision : { note: '', findingIds: [] };
    const selected = state.verifiedFindings.filter(({ findingId }) => findingIds.includes(findingId)).slice(0, limits.maxTasks);
    const iteration = iterationCount + 1;
    const tasks = selected.map((finding) => toTask(finding, state, note, iteration));
    const superseded = selected.map((finding): FindingState => ({ ...finding, status: 'REJECTED', rejectionReason: 'SUPERSEDED' }));
    return Promise.resolve({
      update: {
        investigationTasks: [...state.investigationTasks, ...tasks],
        verifiedFindings: state.verifiedFindings.filter((finding) => !selected.includes(finding)),
        rejectedFindings: [...state.rejectedFindings, ...superseded],
        verifications: [],
        iterationCount: iteration,
        // This round gets the limits of a new one.
        roundBase: { iterations: iterationCount, tokens: usedTokens(state) },
        workflowStatus: 'EXPLORING',
      },
      input: `${selected.length} findings: ${note}`,
      output: `${tasks.length} tasks`,
      events: [{ action: ReviewEvent.IterationStarted, details: { iteration, tasks: tasks.length } }],
      persist: async (tx) => {
        await updateFindings(tx, state.reviewId, superseded);
        await saveTasks(tx, state.reviewId, iteration, tasks);
      },
    });
  }
}

function toTask(finding: FindingState, state: PatchGuardState, note: string, iteration: number): InvestigationTaskState {
  const earlier = state.investigationTasks.find(({ id }) => id === finding.taskId);
  const id = randomUUID();
  return {
    id,
    originId: id,
    filePath: finding.filePath,
    symbol: earlier?.symbol ?? null,
    riskCategory: earlier?.riskCategory ?? 'BUSINESS_LOGIC',
    hypothesis: `${finding.title}. ${finding.description}`.slice(0, 1_000),
    priority: 'HIGH',
    reason: `A person asked to check this again: ${note}`,
    status: 'PENDING',
    iteration,
    purpose: 'INVESTIGATE',
    requests: [],
    requested: true,
  };
}
