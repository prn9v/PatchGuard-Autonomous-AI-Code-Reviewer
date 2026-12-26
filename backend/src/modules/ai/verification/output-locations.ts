import type { LineRange } from '../tools/code-parser';

const escapeRegExp = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * Lines of one file that the output of a test names, such as `src/pay.ts:12:5`,
 * `File "pay/service.py", line 12` or `(Pay.java:12)`.
 */
export function linesNamedIn(output: string, filePath: string): number[] {
  const base = filePath.split('/').at(-1)!;
  const pattern = new RegExp(`([\\w@./\\\\-]*)(?<![\\w-])${escapeRegExp(base)}(?::|", line )(\\d{1,7})`, 'g');
  const lines = new Set<number>();
  for (const [, directory = '', line] of output.matchAll(pattern)) {
    const named = `${directory.replace(/\\/g, '/').replace(/^(\.{0,2}\/)+/, '')}${base}`;
    // Java prints only the name of the file. Other tools print a path that may start higher or lower.
    if (named === base || named === filePath || named.endsWith(`/${filePath}`) || filePath.endsWith(`/${named}`)) {
      lines.add(Number(line));
    }
  }
  return [...lines];
}

/** Whether the output names the finding's own lines, give or take a few. */
export const pointsAt = (output: string, filePath: string, range: LineRange, tolerance: number): boolean =>
  linesNamedIn(output, filePath).some((line) => line >= range.startLine - tolerance && line <= range.endLine + tolerance);
