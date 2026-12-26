import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { ReviewEvent } from '../../../shared/constants/reviews';
import { CRITIC_PROMPT } from '../prompts/prompts';
import { type CriticOutput, criticOutputSchema } from '../schemas/agent-output.schemas';
import type { ContextRequest, FindingState, InvestigationTaskState, RejectionReason } from '../state/investigation.types';
import type { PatchGuardState } from '../state/patchguard.state';
import { ContextBuilder } from '../tools/context-builder';
import { checkFinding, corroboratingSignal, lowerSeverity, separateDuplicates } from '../tools/finding-checks';
import { type AgentContext, type AgentResult, budgetSpent, type InvestigationAgent, type ReviewEventInput } from './agent';
import { addTaskCode } from './task-context';
import { saveTasks, updateFindings } from './task-records';

const FINDINGS_PER_REQUEST = 4;
const MAX_FOLLOW_UPS = 5;
type CriticReview = CriticOutput['reviews'][number];

/**
 * Agent 4: tries to disprove each finding. Checks against the code come first
 * and are final. Gemini then judges what is left without seeing how confident
 * the first agent was. Only a static rule can turn a finding into CONFIRMED,
 * because two model answers that agree are still not proof.
 */
@Injectable()
export class FindingCriticAgent implements InvestigationAgent {
  readonly name = 'Finding Critic';

  async run(state: PatchGuardState, context: AgentContext): Promise<AgentResult> {
    const rejected: FindingState[] = [];
    const reject = (finding: FindingState, reason: RejectionReason, notes: string) =>
      rejected.push({
        ...finding,
        status: 'REJECTED',
        rejectionReason: reason,
        criticNotes: notes,
        ...(reason === 'INSUFFICIENT_EVIDENCE' ? { verificationStatus: 'INSUFFICIENT_EVIDENCE' as const } : {}),
      });

    const checked: FindingState[] = [];
    for (const candidate of state.generatedFindings) {
      const result = await checkFinding(candidate, {
        read: (path) => context.reader.read(path),
        hunks: state.parsedHunks,
        symbols: state.detectedSymbols,
      });
      if (result.ok) checked.push(result.finding);
      else reject(candidate, result.reason, result.notes);
    }
    const { unique, duplicates } = separateDuplicates(checked, state.verifiedFindings);
    for (const { finding, of } of duplicates) reject(finding, 'DUPLICATE', `Describes the same problem as “${of.title}”.`);

    const reviews = await this.review(state, unique, context);
    const mayContinue =
      state.iterationCount - state.roundBase.iterations < context.limits.maxIterations && !budgetSpent(state, context.limits, context.meter.usage);

    const accepted: FindingState[] = [];
    const undecided: { finding: FindingState; review: CriticReview | undefined }[] = [];
    for (const finding of unique) {
      const review = reviews.get(finding.findingId);
      if (review?.verdict === 'REJECTED' || (review && !review.introducedByPullRequest)) {
        const stated = review.rejectionReason === 'NONE' ? 'FALSE_POSITIVE' : review.rejectionReason;
        reject(finding, review.introducedByPullRequest ? stated : 'NOT_INTRODUCED_BY_PR', review.explanation);
      } else if (review?.verdict === 'SUPPORTED' && finding.verificationStatus !== 'INSUFFICIENT_EVIDENCE') {
        accepted.push(accept(finding, review, state));
      } else undecided.push({ finding, review });
    }

    const next = mayContinue ? followUps(state, undecided) : { tasks: [], waiting: new Set<string>() };
    const waiting: FindingState[] = [];
    for (const { finding, review } of undecided) {
      const notes = review?.explanation ?? 'The critic did not reach a decision.';
      if (next.waiting.has(finding.findingId)) waiting.push({ ...finding, criticNotes: notes, verificationStatus: 'POTENTIAL' });
      else reject(finding, 'INSUFFICIENT_EVIDENCE', notes);
    }

    return {
      update: {
        // The requests of this round are either tasks now or no longer needed.
        investigationTasks: [
          ...state.investigationTasks.map((task) => ({
            ...task,
            requests: [],
            status: task.status === 'EXPLORED' ? ('COMPLETED' as const) : task.status,
          })),
          ...next.tasks,
        ],
        generatedFindings: waiting,
        verifiedFindings: [...state.verifiedFindings, ...accepted],
        rejectedFindings: [...state.rejectedFindings, ...rejected],
        iterationCount: next.tasks.length > 0 ? state.iterationCount + 1 : state.iterationCount,
        workflowStatus: next.tasks.length > 0 ? 'EXPLORING' : state.verifiedFindings.length + accepted.length > 0 ? 'VERIFYING' : 'CRITIQUING',
      },
      input: `${state.generatedFindings.length} possible findings`,
      output: `${accepted.length} accepted, ${rejected.length} rejected, ${waiting.length} need more code`,
      events: decisionEvents(accepted, rejected, next.tasks, state.iterationCount + 1),
      persist: async (tx) => {
        await updateFindings(tx, state.reviewId, [...accepted, ...rejected, ...waiting]);
        await tx.investigationTask.updateMany({
          where: { reviewRunId: state.reviewId, status: 'EXPLORED' },
          data: { status: 'COMPLETED' },
        });
        await saveTasks(tx, state.reviewId, state.iterationCount + 1, next.tasks);
      },
    };
  }

  private async review(state: PatchGuardState, findings: FindingState[], context: AgentContext): Promise<Map<string, CriticReview>> {
    // Findings in the same file share most of their code, so they are judged together.
    const sorted = [...findings].sort((a, b) => a.filePath.localeCompare(b.filePath) || a.lineNumber - b.lineNumber);
    const groups: FindingState[][] = [];
    for (let index = 0; index < sorted.length; index += FINDINGS_PER_REQUEST) {
      groups.push(sorted.slice(index, index + FINDINGS_PER_REQUEST));
    }
    const outputs = await Promise.all(
      groups.map(async (group) => {
        const builder = new ContextBuilder(context.limits.maxContextTokens);
        builder.untrusted('findings to review', JSON.stringify(group.map(toClaim), null, 1));
        const ids = new Set(group.map(({ taskId }) => taskId));
        await addTaskCode(builder, state, state.investigationTasks.filter(({ id }) => ids.has(id)), context.reader);
        const { reviews } = await context.gemini.generate({
          schema: criticOutputSchema,
          system: CRITIC_PROMPT,
          prompt: builder.build(),
          meter: context.meter,
          signal: context.signal,
        });
        return reviews;
      }),
    );
    return new Map(outputs.flat().map((review) => [review.findingId, review]));
  }
}

/** The claim without the first agent's confidence, so that the critic forms its own view. */
const toClaim = ({ findingId, title, category, severity, filePath, lineNumber, endLine, description, evidence, impact, suggestedFix }: FindingState) => ({
  findingId,
  title,
  category,
  severity,
  filePath,
  lineNumber,
  endLine,
  description,
  evidence,
  impact,
  suggestedFix,
});

function accept(finding: FindingState, review: CriticReview, state: PatchGuardState): FindingState {
  const signal = corroboratingSignal(finding, state.riskSignals);
  return {
    ...finding,
    status: 'ACCEPTED',
    severity: lowerSeverity(finding.severity, review.severity),
    confidence: Math.min(finding.confidence, review.confidence),
    suggestedFix: review.fixAssessment === 'WRONG' ? null : finding.suggestedFix,
    verificationStatus: signal ? 'CONFIRMED' : 'POTENTIAL',
    criticNotes: [review.explanation, signal && `Static rule: ${signal.message}.`].filter(Boolean).join(' '),
  };
}

/** Turns requests for more code into tasks of the next iteration. */
function followUps(
  state: PatchGuardState,
  undecided: { finding: FindingState; review: CriticReview | undefined }[],
): { tasks: InvestigationTaskState[]; waiting: Set<string> } {
  const tasks: InvestigationTaskState[] = [];
  const waiting = new Set<string>();
  const known = new Set(state.relevantFunctions.map(({ name, filePath }) => `${filePath}#${name}`));
  const isNew = ({ symbol, filePath }: ContextRequest) => !known.has(`${filePath}#${symbol}`);
  const add = (origin: InvestigationTaskState, purpose: InvestigationTaskState['purpose'], requests: ContextRequest[]) => {
    if (requests.length === 0 || tasks.length >= MAX_FOLLOW_UPS) return false;
    tasks.push({
      ...origin,
      id: randomUUID(),
      reason: requests.map(({ reason }) => reason).join(' ').slice(0, 500) || 'More code is needed to decide',
      status: 'PENDING',
      iteration: state.iterationCount + 1,
      purpose,
      requests,
    });
    return true;
  };

  for (const { finding, review } of undecided) {
    const origin = state.investigationTasks.find(({ id }) => id === finding.taskId);
    if (!origin) continue;
    const requests = [...(review?.contextRequests ?? []), ...origin.requests].filter(isNew);
    if (add(origin, 'VERIFY', requests)) waiting.add(finding.findingId);
  }
  const judged = new Set(state.generatedFindings.map(({ taskId }) => taskId));
  for (const task of state.investigationTasks) {
    // The first agent could not decide and reported nothing, so it looks again with more code.
    if (task.iteration === state.iterationCount && !judged.has(task.id)) add(task, 'INVESTIGATE', task.requests.filter(isNew));
  }
  return { tasks, waiting };
}

function decisionEvents(
  accepted: FindingState[],
  rejected: FindingState[],
  followUpTasks: InvestigationTaskState[],
  iteration: number,
): ReviewEventInput[] {
  const describe = ({ findingId, title, severity, category, filePath, lineNumber }: FindingState) => ({
    findingId,
    title,
    severity,
    category,
    filePath,
    lineNumber,
  });
  return [
    ...accepted.map((finding) => ({
      action: ReviewEvent.FindingAccepted,
      details: { ...describe(finding), verificationStatus: finding.verificationStatus },
    })),
    ...rejected.map((finding) => ({
      action: ReviewEvent.FindingRejected,
      details: { ...describe(finding), reason: finding.rejectionReason ?? '' },
    })),
    ...(followUpTasks.length > 0
      ? [{ action: ReviewEvent.IterationStarted, details: { iteration, tasks: followUpTasks.length } }]
      : []),
  ];
}
