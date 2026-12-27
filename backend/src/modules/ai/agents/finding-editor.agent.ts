import { Injectable } from '@nestjs/common';
import type { FindingEdit, FindingState } from '../state/investigation.types';
import type { PatchGuardState } from '../state/patchguard.state';
import type { AgentResult, InvestigationAgent } from './agent';
import { updateFindings } from './task-records';

/** Applies the changes that a person made to the findings. They were checked when they were sent. */
@Injectable()
export class FindingEditorAgent implements InvestigationAgent {
  readonly name = 'Finding Editor';

  run(state: PatchGuardState): Promise<AgentResult> {
    const { decision } = state;
    const edits = new Map(decision?.action === 'EDIT' ? decision.edits.map((edit) => [edit.findingId, edit]) : []);
    const editedAt = decision?.action === 'EDIT' ? decision.decidedAt : new Date().toISOString();
    const kept: FindingState[] = [];
    const excluded: FindingState[] = [];
    for (const finding of state.verifiedFindings) {
      const edit = edits.get(finding.findingId);
      if (!edit) kept.push(finding);
      else if (edit.exclude) excluded.push({ ...finding, status: 'REJECTED', rejectionReason: 'EXCLUDED_BY_PERSON' });
      else kept.push(applyEdit(finding, edit, editedAt));
    }
    const changed = kept.filter(({ findingId }) => edits.has(findingId));
    return Promise.resolve({
      update: {
        verifiedFindings: kept,
        rejectedFindings: [...state.rejectedFindings, ...excluded],
        verifications: state.verifications.filter(({ findingId }) => kept.some((finding) => finding.findingId === findingId)),
        workflowStatus: 'AWAITING_APPROVAL',
      },
      input: `${edits.size} edits by a person`,
      output: `${changed.length} changed, ${excluded.length} left out`,
      persist: (tx) => updateFindings(tx, state.reviewId, [...changed, ...excluded]),
    });
  }
}

export function applyEdit(finding: FindingState, { findingId: _id, exclude: _exclude, ...changes }: FindingEdit, editedAt: string): FindingState {
  const given = Object.fromEntries(Object.entries(changes).filter(([, value]) => value !== undefined));
  return { ...finding, ...given, editedAt };
}
