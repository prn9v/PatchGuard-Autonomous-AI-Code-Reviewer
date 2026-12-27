import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { ReviewEvent } from '../../../shared/constants/reviews';
import { GENERATOR_PROMPT } from '../prompts/prompts';
import { type GeneratorOutput, generatorOutputSchema } from '../schemas/agent-output.schemas';
import type { FindingState, InvestigationTaskState } from '../state/investigation.types';
import type { PatchGuardState } from '../state/patchguard.state';
import { ContextBuilder } from '../tools/context-builder';
import { PRIORITY_RANK } from '../tools/risk-rules';
import { type AgentContext, type AgentResult, budgetSpent, type InvestigationAgent } from './agent';
import { addTaskCode } from './task-context';
import { saveFindings, updateTasks } from './task-records';

/** Tasks per step. A checkpoint follows each step, so an interruption repeats at most this many. */
export const TASKS_PER_STEP = 3;

export const openInvestigations = (state: PatchGuardState): InvestigationTaskState[] =>
  state.investigationTasks
    .filter(({ status, purpose }) => status === 'EXPLORED' && purpose === 'INVESTIGATE')
    .sort((a, b) => PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority]);

/** Agent 3: investigates each hypothesis with Gemini and writes down concrete findings. */
@Injectable()
export class FindingGeneratorAgent implements InvestigationAgent {
  readonly name = 'AI Finding Generator';

  async run(state: PatchGuardState, context: AgentContext): Promise<AgentResult> {
    const open = openInvestigations(state);
    if (budgetSpent(state, context.limits)) return this.skip(state, open);

    const batch = open.slice(0, TASKS_PER_STEP);
    const results = await Promise.all(
      batch.map(async (task) => ({ task, output: await this.investigate(state, task, context) })),
    );
    const findings = results.flatMap(({ task, output }) => toFindings(task, output));
    const done = new Map<string, InvestigationTaskState>(
      results.map(({ task, output }) => [
        task.id,
        { ...task, status: 'COMPLETED', requests: output.contextRequests.filter(({ symbol, filePath }) => symbol || filePath) },
      ]),
    );
    return {
      update: {
        investigationTasks: state.investigationTasks.map((task) => done.get(task.id) ?? task),
        generatedFindings: [...state.generatedFindings, ...findings],
        workflowStatus: open.length > batch.length ? 'INVESTIGATING' : 'CRITIQUING',
      },
      input: batch.map(({ filePath, symbol }) => (symbol ? `${symbol} in ${filePath}` : filePath)).join('; '),
      output: `${findings.length} possible findings`,
      events: findings.map(({ findingId, title, severity, category, filePath, lineNumber }) => ({
        action: ReviewEvent.FindingGenerated,
        details: { findingId, title, severity, category, filePath, lineNumber },
      })),
      persist: async (tx) => {
        await saveFindings(tx, state.reviewId, batch.map(({ id }) => id), findings);
        await updateTasks(tx, [...done.values()]);
      },
    };
  }

  private async investigate(state: PatchGuardState, task: InvestigationTaskState, context: AgentContext): Promise<GeneratorOutput> {
    const builder = new ContextBuilder(context.limits.maxContextTokens);
    builder.untrusted(
      'hypothesis',
      `${task.hypothesis}\nRisk: ${task.riskCategory}, ${task.priority}\nFile: ${task.filePath}\nSymbol: ${task.symbol ?? 'whole file'}\nReason: ${task.reason}`,
    );
    const signals = state.riskSignals.filter(({ filePath, supports }) => filePath === task.filePath && supports.length > 0);
    if (signals.length > 0) {
      builder.untrusted('static rules', signals.map(({ startLine, message }) => `line ${startLine}: ${message}`).join('\n'));
    }
    await addTaskCode(builder, state, [task], context.reader);
    return context.gemini.generate({
      schema: generatorOutputSchema,
      system: GENERATOR_PROMPT,
      prompt: builder.build(),
      meter: context.meter,
      signal: context.signal,
    });
  }

  private skip(state: PatchGuardState, open: InvestigationTaskState[]): AgentResult {
    const skipped = new Map<string, InvestigationTaskState>(open.map((task) => [task.id, { ...task, status: 'SKIPPED' }]));
    return {
      update: {
        investigationTasks: state.investigationTasks.map((task) => skipped.get(task.id) ?? task),
        workflowStatus: 'CRITIQUING',
      },
      input: `${open.length} tasks`,
      output: 'Skipped, because the token budget of this review is used up',
      persist: (tx) => updateTasks(tx, [...skipped.values()]),
    };
  }
}

function toFindings(task: InvestigationTaskState, { findings }: GeneratorOutput): FindingState[] {
  return findings.map(({ assessment, ...finding }) => ({
    ...finding,
    findingId: randomUUID(),
    taskId: task.id,
    // The model's own certainty is not a verification, so CONFIRMED starts as POTENTIAL.
    verificationStatus: assessment === 'INSUFFICIENT_EVIDENCE' ? 'INSUFFICIENT_EVIDENCE' : 'POTENTIAL',
    status: 'CANDIDATE',
    rejectionReason: null,
    criticNotes: null,
  }));
}
