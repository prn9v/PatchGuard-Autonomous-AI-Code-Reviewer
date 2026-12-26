import type { Prisma } from '@prisma/client';
import type { ChangedFile, ExploredFile, RiskAssessment, WorkflowStatus } from '../state/investigation.types';
import type { PatchGuardState } from '../state/patchguard.state';

/** The part of the state that the dashboard shows. Stored in ReviewRun.progress. */
export interface ReviewProgress {
  stage: WorkflowStatus;
  iteration: number;
  changedFiles: Omit<ChangedFile, 'imports'>[];
  riskCategories: RiskAssessment[];
  exploredFiles: ExploredFile[];
  relatedTests: string[];
}

export function toProgress(state: PatchGuardState): Prisma.InputJsonObject {
  const progress: ReviewProgress = {
    stage: state.workflowStatus,
    // Each investigation that a person asks for counts from one again.
    iteration: state.iterationCount - state.roundBase.iterations,
    changedFiles: state.changedFiles.map(({ filePath, previousPath, status, language, additions, deletions, routes, skipReason }) => ({
      filePath,
      previousPath,
      status,
      language,
      additions,
      deletions,
      routes,
      skipReason,
    })),
    riskCategories: state.riskCategories,
    exploredFiles: state.exploredFiles,
    relatedTests: state.relatedTests,
  };
  return progress as unknown as Prisma.InputJsonObject;
}
