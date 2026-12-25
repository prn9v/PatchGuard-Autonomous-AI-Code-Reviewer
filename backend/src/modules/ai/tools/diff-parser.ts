import type { ParsedHunk } from '../state/investigation.types';

const HUNK_HEADER = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/;

/** Parses the `patch` that GitHub returns for one file. */
export function parsePatch(filePath: string, patch: string): ParsedHunk[] {
  const hunks: ParsedHunk[] = [];
  let hunk: ParsedHunk | undefined;
  let oldLine = 0;
  let newLine = 0;
  for (const raw of patch.split('\n')) {
    const header = HUNK_HEADER.exec(raw);
    if (header) {
      oldLine = Number(header[1]);
      newLine = Number(header[3]);
      hunk = {
        filePath,
        oldStart: oldLine,
        oldLines: Number(header[2] ?? 1),
        newStart: newLine,
        newLines: Number(header[4] ?? 1),
        added: [],
        removed: [],
      };
      hunks.push(hunk);
      continue;
    }
    if (!hunk) continue;
    const text = raw.slice(1).replace(/\r$/, '');
    if (raw.startsWith('+')) {
      hunk.added.push({ line: newLine, text });
      newLine += 1;
    } else if (raw.startsWith('-')) {
      hunk.removed.push({ line: oldLine, text });
      oldLine += 1;
    } else if (!raw.startsWith('\\')) {
      oldLine += 1;
      newLine += 1;
    }
  }
  return hunks;
}

/**
 * Lines of the new file that a hunk touches. A hunk that only removes code
 * touches the two lines around the gap.
 */
export function touchedRanges(hunk: ParsedHunk): { startLine: number; endLine: number }[] {
  const ranges: { startLine: number; endLine: number }[] = [];
  for (const { line } of hunk.added) {
    const last = ranges.at(-1);
    if (last && line === last.endLine + 1) last.endLine = line;
    else ranges.push({ startLine: line, endLine: line });
  }
  for (const { line } of hunk.removed) {
    const at = newPositionOf(hunk, line);
    ranges.push({ startLine: Math.max(1, at - 1), endLine: Math.max(1, at) });
  }
  return ranges;
}

/** Where a removed line would be in the new file. */
export function newPositionOf(hunk: ParsedHunk, oldLine: number): number {
  const removedBefore = hunk.removed.filter(({ line }) => line < oldLine).length;
  const keptBefore = oldLine - hunk.oldStart - removedBefore;
  // Walk the new side until as many unchanged lines have passed.
  const added = new Set(hunk.added.map(({ line }) => line));
  let position = Math.max(1, hunk.newStart);
  let kept = 0;
  while (kept < keptBefore) {
    if (!added.has(position)) kept += 1;
    position += 1;
  }
  return position;
}

export const overlaps = (
  a: { startLine: number; endLine: number },
  b: { startLine: number; endLine: number },
): boolean => a.startLine <= b.endLine && b.startLine <= a.endLine;
