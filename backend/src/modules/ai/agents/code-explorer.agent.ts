import { Injectable } from '@nestjs/common';
import { ReviewEvent } from '../../../shared/constants/reviews';
import type { InvestigationTaskState } from '../state/investigation.types';
import type { PatchGuardState } from '../state/patchguard.state';
import { CodeExplorer } from '../tools/code-explorer';
import type { AgentContext, AgentResult, InvestigationAgent } from './agent';
import { updateTasks } from './task-records';

/** Agent 2: collects the code around each task with Tree-sitter. It does not call Gemini. */
@Injectable()
export class CodeExplorerAgent implements InvestigationAgent {
  readonly name = 'Code & Symbol Explorer';
  readonly startEvent = ReviewEvent.CodeExplorationStarted;

  async run(state: PatchGuardState, { reader, limits, signal }: AgentContext): Promise<AgentResult> {
    const pending = state.investigationTasks.filter(({ status }) => status === 'PENDING');
    const explorer = new CodeExplorer(
      reader,
      limits,
      state.detectedSymbols,
      state.changedFiles.filter(({ skipReason, status }) => !skipReason && status !== 'removed').map(({ filePath }) => filePath),
      { code: state.relevantFunctions, files: state.exploredFiles },
    );
    for (const task of pending) {
      signal.throwIfAborted();
      await explorer.explore(task);
    }

    const explored = new Map<string, InvestigationTaskState>(
      pending.map((task) => [task.id, { ...task, status: 'EXPLORED' }]),
    );
    const { relevantCode, exploredFiles } = explorer;
    return {
      update: {
        investigationTasks: state.investigationTasks.map((task) => explored.get(task.id) ?? task),
        relevantFunctions: relevantCode,
        exploredFiles,
        relatedTests: exploredFiles.filter(({ relations }) => relations.includes('test')).map(({ filePath }) => filePath),
        workflowStatus: 'CLASSIFYING',
      },
      input: `${pending.length} tasks`,
      output:
        `${relevantCode.length - state.relevantFunctions.length} code sections added, ${exploredFiles.length} files read in total` +
        (reader.limitReached ? '. A file limit was reached, so some code was not read' : ''),
      persist: (tx) => updateTasks(tx, [...explored.values()]),
    };
  }
}
