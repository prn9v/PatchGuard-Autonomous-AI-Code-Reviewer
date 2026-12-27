import type { ReviewOutcome } from '../state/investigation.types';
import type { PatchGuardState } from '../state/patchguard.state';

const count = (value: number, one: string, many = `${one}s`): string => `${value} ${value === 1 ? one : many}`;

const OUTCOMES: Record<ReviewOutcome, string> = {
  PUBLISHED: ' The review was published on GitHub.',
  REJECTED: ' A person decided not to publish it.',
  EXPIRED: ' Nobody approved it in time, so it was not published.',
};

/** Written from the results, not by a model, so that it cannot contradict them. */
export function summarize({ verifiedFindings, changedFiles, investigationTasks, riskCategories, outcome }: PatchGuardState): string {
  const reviewed = changedFiles.filter(({ skipReason }) => skipReason === null).length;
  if (reviewed === 0) return 'This pull request changes no code that PatchGuard can review.';

  const skipped = investigationTasks.filter(({ status }) => status === 'SKIPPED').length;
  const incomplete = skipped > 0 ? ` ${count(skipped, 'task was', 'tasks were')} skipped because the token budget was used up.` : '';
  const scope = `${count(reviewed, 'changed file')} and ${count(investigationTasks.length, 'possible problem')} checked.`;
  if (verifiedFindings.length === 0) return `No defects found. ${scope}${incomplete}`;

  const severities = (['CRITICAL', 'HIGH', 'MEDIUM', 'LOW'] as const)
    .map((severity) => ({ severity, total: verifiedFindings.filter((finding) => finding.severity === severity).length }))
    .filter(({ total }) => total > 0)
    .map(({ severity, total }) => `${total} ${severity.toLowerCase()}`)
    .join(', ');
  const areas = riskCategories.length > 0 ? ` ${count(riskCategories.length, 'risk area')} affected.` : '';
  return `${count(verifiedFindings.length, 'finding')}: ${severities}. ${scope}${areas}${incomplete}${outcome ? OUTCOMES[outcome] : ''}`;
}
