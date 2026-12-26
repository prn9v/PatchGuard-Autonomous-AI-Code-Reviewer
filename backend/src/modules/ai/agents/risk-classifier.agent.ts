import { Injectable } from '@nestjs/common';
import { ReviewEvent } from '../../../shared/constants/reviews';
import { CLASSIFIER_PROMPT } from '../prompts/prompts';
import { type ClassifierOutput, classifierOutputSchema } from '../schemas/agent-output.schemas';
import type { InvestigationTaskState, RiskAssessment, RiskSignal } from '../state/investigation.types';
import type { PatchGuardState } from '../state/patchguard.state';
import { addedLinesOf, ContextBuilder, renderCode, renderHunks } from '../tools/context-builder';
import { AREA_NAMES, PRIORITY_RANK } from '../tools/risk-rules';
import type { AgentContext, AgentResult, InvestigationAgent } from './agent';
import { updateTasks } from './task-records';

const MAX_LINES_PER_CODE = 80;

/** Weighs each task against the collected code and drops the ones that the code disproves. */
@Injectable()
export class RiskClassifierAgent implements InvestigationAgent {
  readonly name = 'Risk Classifier';

  async run(state: PatchGuardState, context: AgentContext): Promise<AgentResult> {
    const open = state.investigationTasks.filter(
      ({ status, purpose, requests }) => status === 'EXPLORED' && purpose === 'INVESTIGATE' && requests.length === 0,
    );
    let assessed: InvestigationTaskState[] = [];
    // Follow-up tasks were already judged worth a look by the agent that asked for them.
    if (open.length > 0) {
      const output = await context.gemini.generate({
        schema: classifierOutputSchema,
        system: CLASSIFIER_PROMPT,
        prompt: await buildPrompt(state, open, context),
        meter: context.meter,
        signal: context.signal,
      });
      assessed = applyAssessments(open, output, state.riskSignals);
    }
    const byId = new Map(assessed.map((task) => [task.id, task]));
    const tasks = state.investigationTasks.map((task) => byId.get(task.id) ?? task);
    const riskCategories = mergeRisks(state.riskCategories, assessed);
    const dismissed = assessed.filter(({ status }) => status === 'DISMISSED').length;

    return {
      update: { investigationTasks: tasks, riskCategories, workflowStatus: 'INVESTIGATING' },
      input: `${open.length} tasks`,
      output: `${open.length - dismissed} to investigate, ${dismissed} dismissed`,
      events:
        state.iterationCount === 1
          ? riskCategories.map(({ category, level, files, reasons }) => ({
              action: ReviewEvent.RiskDetected,
              details: { category, level, files: files.slice(0, 20), reason: reasons[0] ?? AREA_NAMES[category] },
            }))
          : [],
      persist: (tx) => updateTasks(tx, assessed),
    };
  }
}

async function buildPrompt(state: PatchGuardState, tasks: InvestigationTaskState[], { reader, limits }: AgentContext): Promise<string> {
  const builder = new ContextBuilder(limits.maxContextTokens);
  builder.untrusted(
    'tasks',
    tasks
      .map(
        ({ id, filePath, symbol, riskCategory, priority, hypothesis }) =>
          `taskId ${id}\n  ${filePath} ${symbol ?? ''}\n  ${riskCategory}, ${priority}\n  ${hypothesis}`,
      )
      .join('\n'),
  );
  const shown = new Set<string>();
  // Changed code of all tasks first, then what surrounds it.
  for (const depth of [0, 1]) {
    for (const task of tasks) {
      if (depth === 0 && !shown.has(task.filePath)) {
        shown.add(task.filePath);
        builder.untrusted(`diff of ${task.filePath}`, renderHunks(state.parsedHunks.filter(({ filePath }) => filePath === task.filePath)));
      }
      for (const code of state.relevantFunctions) {
        const key = `${code.filePath}@${code.startLine}`;
        if (code.depth !== depth || !code.originIds.includes(task.originId) || shown.has(key)) continue;
        shown.add(key);
        const file = await reader.read(code.filePath);
        if (!file) continue;
        const end = Math.min(code.endLine, code.startLine + MAX_LINES_PER_CODE);
        builder.untrusted(
          `${code.relation} ${code.name} in ${code.filePath}`,
          renderCode(file, code.startLine, end, addedLinesOf(state.parsedHunks, code.filePath)),
        );
      }
    }
  }
  return builder.build();
}

/** The model cannot dismiss a task with a defect signal from a static rule, or one that a person asked for. */
export function applyAssessments(
  tasks: InvestigationTaskState[],
  { assessments }: ClassifierOutput,
  signals: RiskSignal[],
): InvestigationTaskState[] {
  return tasks.map((task) => {
    const assessment = assessments.find(({ taskId }) => taskId === task.id);
    if (!assessment) return task;
    const { decision, riskCategory, priority } = assessment;
    const backed = signals.some(({ supports, filePath, message }) => supports.length > 0 && filePath === task.filePath && message === task.hypothesis);
    if (backed || task.requested) return task;
    return { ...task, riskCategory, priority, status: decision === 'DISMISS' ? 'DISMISSED' : task.status };
  });
}

function mergeRisks(current: RiskAssessment[], tasks: InvestigationTaskState[]): RiskAssessment[] {
  const merged = new Map(current.map((risk) => [risk.category, { ...risk, files: [...risk.files], reasons: [...risk.reasons] }]));
  for (const { status, riskCategory, priority, filePath, hypothesis } of tasks) {
    if (status === 'DISMISSED') continue;
    const risk = merged.get(riskCategory) ?? { category: riskCategory, level: priority, files: [], reasons: [] };
    if (PRIORITY_RANK[priority] < PRIORITY_RANK[risk.level]) risk.level = priority;
    if (!risk.files.includes(filePath)) risk.files.push(filePath);
    if (!risk.reasons.includes(hypothesis)) risk.reasons.unshift(hypothesis);
    merged.set(riskCategory, risk);
  }
  return [...merged.values()].sort((a, b) => PRIORITY_RANK[a.level] - PRIORITY_RANK[b.level]);
}
