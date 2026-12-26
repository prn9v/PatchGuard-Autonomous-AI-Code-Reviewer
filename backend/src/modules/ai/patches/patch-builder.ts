import { applyPatch, createTwoFilesPatch } from 'diff';
import type { PatchOutput } from '../schemas/agent-output.schemas';
import { parseCode } from '../tools/code-parser';
import { isGeneratedPath, languageOf } from '../tools/languages';
import { isSecretPath, redactSecrets } from '../tools/redaction';

const MAX_CHANGED_LINES = 120;

export interface BuiltPatch {
  startLine: number;
  endLine: number;
  originalCode: string;
  suggestedCode: string;
  unifiedDiff: string;
}

export type PatchResult = { ok: true; patch: BuiltPatch } | { ok: false; reason: string };

const reject = (reason: string): PatchResult => ({ ok: false, reason });
const trimEnd = (text: string): string => text.replace(/[ \t\r]+$/, '');
const linesOf = (text: string): string[] => (text === '' ? [] : text.replace(/\r\n/g, '\n').replace(/\n$/, '').split('\n').map(trimEnd));

/**
 * Turns the edits of a model into a unified diff. The diff is written here
 * from the real file, never by the model, and has to apply to that file.
 */
export function buildPatch(filePath: string, content: string, edits: PatchOutput['edits']): PatchResult {
  if (isSecretPath(filePath) || isGeneratedPath(filePath)) return reject('This file must not be changed.');
  if (edits.length === 0) return reject('Gemini did not suggest a change.');
  const language = languageOf(filePath);
  if (!language) return reject('PatchGuard cannot check the syntax of this file type.');

  const eol = content.includes('\r\n') ? '\r' : '';
  const lines = content.split('\n');
  const sorted = [...edits].sort((a, b) => a.startLine - b.startLine);
  for (const [index, { startLine, endLine, original, replacement }] of sorted.entries()) {
    if (startLine < 1 || endLine < startLine || endLine > lines.length) return reject(`Lines ${startLine} to ${endLine} do not exist.`);
    if (index > 0 && startLine <= sorted[index - 1]!.endLine) return reject('The edits overlap.');
    const current = lines.slice(startLine - 1, endLine).map(trimEnd);
    const claimed = linesOf(original);
    // An empty line at the end of the quote gets lost easily.
    while (claimed.length < current.length && current[claimed.length] === '') claimed.push('');
    if (current.join('\n') !== claimed.join('\n')) {
      return reject(`Lines ${startLine} to ${endLine} do not contain the code that the suggestion wants to replace.`);
    }
    if (/\[REDACTED\]/.test(replacement)) return reject('The suggestion touches a hidden credential.');
  }

  const patched = [...lines];
  for (const { startLine, endLine, replacement } of [...sorted].reverse()) {
    patched.splice(startLine - 1, endLine - startLine + 1, ...linesOf(replacement).map((line) => `${line}${eol}`));
  }
  const result = patched.join('\n');
  if (result === content) return reject('The suggestion changes nothing.');

  const before = parseCode(content, language);
  if (!before?.hasErrors && (parseCode(result, language)?.hasErrors ?? true)) return reject('The changed file would have a syntax error.');

  const unifiedDiff = createTwoFilesPatch(`a/${filePath}`, `b/${filePath}`, content, result, undefined, undefined, { context: 3 })
    .replace(/^=+\n/, '')
    .replace(/^(--- .*?|\+\+\+ .*?)\t?$/gm, '$1');
  const changes = unifiedDiff.split('\n').slice(2).filter((line) => /^[+-]/.test(line)).length;
  if (changes > MAX_CHANGED_LINES) return reject(`The suggestion changes ${changes} lines. PatchGuard accepts at most ${MAX_CHANGED_LINES}.`);
  if (applyPatch(content, unifiedDiff) !== result) return reject('The suggestion does not apply to the reviewed commit.');

  const startLine = sorted[0]!.startLine;
  const endLine = sorted.at(-1)!.endLine;
  const added = patched.length - lines.length;
  const cut = (source: string[], last: number) => source.slice(startLine - 1, last).map(trimEnd).join('\n');
  const originalCode = cut(lines, endLine);
  const suggestedCode = cut(patched, endLine + added);
  if ([unifiedDiff, originalCode, suggestedCode].some((text) => redactSecrets(text) !== text)) {
    return reject('The change is next to a credential, so it is not shown.');
  }
  return { ok: true, patch: { startLine, endLine, originalCode, suggestedCode, unifiedDiff } };
}
