import type { InvestigationTaskState, RelevantCode } from '../state/investigation.types';
import type { PatchGuardState } from '../state/patchguard.state';
import { addedLinesOf, type ContextBuilder, renderCode, renderHunks } from '../tools/context-builder';
import type { RepositoryReader } from '../tools/repository-reader';

const RELATION_ORDER: RelevantCode['relation'][] = [
  'changed',
  'requested',
  'middleware',
  'caller',
  'callee',
  'config',
  'test',
];

/** Adds the diff and the collected code of some tasks, most important first. */
export async function addTaskCode(
  builder: ContextBuilder,
  state: PatchGuardState,
  tasks: InvestigationTaskState[],
  reader: RepositoryReader,
): Promise<void> {
  const origins = new Set(tasks.map(({ originId }) => originId));
  const code = state.relevantFunctions
    .filter(({ originIds }) => originIds.some((id) => origins.has(id)))
    .sort((a, b) => RELATION_ORDER.indexOf(a.relation) - RELATION_ORDER.indexOf(b.relation) || a.depth - b.depth);

  for (const path of new Set(tasks.map(({ filePath }) => filePath))) {
    builder.untrusted(`diff of ${path}`, renderHunks(state.parsedHunks.filter(({ filePath }) => filePath === path)));
  }
  for (const { filePath, name, relation, startLine, endLine } of code) {
    const file = await reader.read(filePath);
    if (!file) continue;
    const rendered = renderCode(file, startLine, endLine, addedLinesOf(state.parsedHunks, filePath));
    builder.untrusted(`${relation}: ${name} in ${filePath}`, rendered);
  }
}
