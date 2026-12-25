import { readerFor } from '../../../../test/support/agent-harness';
import { FILES, GATEWAY, SERVICE, SERVICE_PATCH, doubleCharge, sqlInjection } from '../../../../test/support/payment-repo';
import type { FindingState } from '../state/investigation.types';
import { parsePatch } from './diff-parser';
import { checkFinding, corroboratingSignal, isDuplicate, locateQuote, separateDuplicates } from './finding-checks';

const finding = (source: object = doubleCharge(), overrides: Partial<FindingState> = {}): FindingState =>
  ({
    ...source,
    findingId: 'f1',
    taskId: 't1',
    verificationStatus: 'POTENTIAL',
    status: 'CANDIDATE',
    rejectionReason: null,
    criticNotes: null,
    ...overrides,
  }) as FindingState;

const { reader } = readerFor(FILES);
const check = (item: FindingState) =>
  checkFinding(item, { read: (path) => reader.read(path), hunks: parsePatch(SERVICE, SERVICE_PATCH), symbols: [] });

describe('checkFinding', () => {
  it('accepts a finding whose code and lines are real', async () => {
    const result = await check(finding());
    expect(result).toMatchObject({ ok: true, finding: { lineNumber: 8, endLine: 9 } });
    // The removed line gets its true position in the old file.
    expect(result.ok && result.finding.evidence[1]).toMatchObject({ source: 'REMOVED', startLine: 9 });
  });

  it.each([
    ['UNKNOWN_FILE', { filePath: 'src/imagined.ts' }],
    ['INVALID_LINES', { lineNumber: 900, endLine: 901 }],
    ['INVALID_LINES', { lineNumber: 9, endLine: 8 }],
    ['INVALID_LINES', { lineNumber: 0, endLine: 8 }],
    ['VAGUE', { description: 'Could be better.' }],
    ['VAGUE', { impact: 'Bad' }],
    ['EVIDENCE_NOT_FOUND', { evidence: [] }],
    ['EVIDENCE_NOT_FOUND', { evidence: [{ filePath: SERVICE, startLine: 9, endLine: 9, quote: 'await refundEverything();', source: 'HEAD' as const }] }],
    ['EVIDENCE_NOT_FOUND', { evidence: [{ filePath: SERVICE, startLine: 9, endLine: 9, quote: '}', source: 'HEAD' as const }] }],
  ])('rejects with %s: %j', async (reason, overrides) => {
    await expect(check(finding(doubleCharge(), overrides))).resolves.toMatchObject({ ok: false, reason });
  });

  it('rejects a problem in code that the pull request did not touch', async () => {
    const unrelated = finding(doubleCharge(), {
      filePath: GATEWAY,
      lineNumber: 6,
      endLine: 6,
      evidence: [{ filePath: GATEWAY, startLine: 6, endLine: 6, quote: 'return fetch(path', source: 'HEAD' }],
    });
    await expect(check(unrelated)).resolves.toMatchObject({ ok: false, reason: 'NOT_RELATED_TO_CHANGE' });
  });

  it('moves wrong line numbers to where the quoted code is', async () => {
    const far = finding(sqlInjection(), { lineNumber: 1, endLine: 1 });
    far.lineNumber = far.endLine = 1;
    const { reader: longReader } = readerFor({ [SERVICE]: `${'\n'.repeat(40)}${FILES[SERVICE]}` });
    const hunks = parsePatch(SERVICE, SERVICE_PATCH.replace('@@ -6,9 +6,8', '@@ -46,9 +46,8'));
    const result = await checkFinding(far, { read: (path) => longReader.read(path), hunks, symbols: [] });
    expect(result).toMatchObject({ ok: true, finding: { lineNumber: 50, endLine: 50 } });
  });
});

describe('locateQuote', () => {
  const lines = ['a();', 'save(order);', '', 'b();', 'save(order);'];
  it('takes the match closest to the claimed line', () => {
    expect(locateQuote(lines, 'save(order);', 5)).toEqual({ startLine: 5, endLine: 5 });
    expect(locateQuote(lines, 'save(order);', 1)).toEqual({ startLine: 2, endLine: 2 });
  });
  it('ignores blank lines, spacing and copied line numbers', () => {
    expect(locateQuote(lines, '    2 | save(order);\n    4 |   b();', 2)).toEqual({ startLine: 2, endLine: 4 });
  });
});

describe('duplicates', () => {
  it('finds the same problem in the same place under another name', () => {
    const original = finding();
    const renamed = finding(doubleCharge({ title: 'Charging twice', lineNumber: 9, endLine: 10, confidence: 0.5 }), { findingId: 'f2' });
    expect(isDuplicate(original, renamed)).toBe(true);
    expect(isDuplicate(original, finding(sqlInjection()))).toBe(false);
    expect(isDuplicate(original, { ...renamed, lineNumber: 60, endLine: 61 })).toBe(false);
    const { unique, duplicates } = separateDuplicates([renamed, original], []);
    expect(unique).toEqual([original]);
    expect(duplicates).toMatchObject([{ finding: { findingId: 'f2' }, of: { findingId: 'f1' } }]);
    expect(separateDuplicates([renamed], [original]).unique).toEqual([]);
  });
});

it('links a finding only to a static rule about the same problem', () => {
  const signal = {
    id: 'S1',
    rule: 'sql-built-from-values',
    riskCategory: 'DATABASE' as const,
    filePath: SERVICE,
    startLine: 10,
    endLine: 10,
    message: 'SQL',
    supports: ['SQL_INJECTION' as const],
  };
  expect(corroboratingSignal(finding(sqlInjection()), [signal])).toBe(signal);
  expect(corroboratingSignal(finding(), [signal])).toBeUndefined();
  expect(corroboratingSignal(finding(sqlInjection()), [{ ...signal, startLine: 90, endLine: 90 }])).toBeUndefined();
});
