import { nodeProject, sandboxTest, testStep } from '../../../../test/support/fake-sandbox';
import { SERVICE, TEST } from '../../../../test/support/payment-repo';
import type { SandboxProject } from '../../sandbox/sandbox.contract';
import type { FindingState } from '../state/investigation.types';
import { linesNamedIn } from './output-locations';
import { judge } from './verdicts';

const finding = { findingId: 'f', filePath: SERVICE, lineNumber: 8, endLine: 9 } as FindingState;
const failure = (message: string, overrides = {}) => sandboxTest({ status: 'FAILED', message, ...overrides });
const AT_LINES = `Error: charged twice\n    at PaymentService.processPayment (/work/src/${SERVICE}:9:11)`;
const ELSEWHERE = `Error: x\n    at describe (${SERVICE}:120:3)`;

const statusOf = (head: SandboxProject[], base: SandboxProject[] | null = null, relatedTests = [TEST]) =>
  judge({ finding, relatedTests, head, base });
const ran = (...tests: Parameters<typeof testStep>[0]) => [nodeProject(testStep(tests))];

describe('judge', () => {
  it('verifies only a regression that fails at the lines of the finding', () => {
    expect(statusOf(ran(failure(AT_LINES)), ran(sandboxTest()))).toMatchObject({ status: 'VERIFIED', source: 'charges once' });
  });

  it('is more careful without a comparison, or when the failure is somewhere else', () => {
    expect(statusOf(ran(failure(AT_LINES))).status).toBe('PARTIALLY_VERIFIED');
    expect(statusOf(ran(failure(ELSEWHERE)), ran(sandboxTest())).status).toBe('PARTIALLY_VERIFIED');
    // A new test has no earlier result.
    expect(statusOf(ran(failure(AT_LINES)), ran(sandboxTest({ name: 'another' }))).status).toBe('PARTIALLY_VERIFIED');
  });

  it('does not take a failing test as proof of an unrelated finding', () => {
    const unrelated = failure('Error at src/other.ts:9:1', { file: 'test/other.spec.ts', name: 'other' });
    const before = sandboxTest({ file: 'test/other.spec.ts', name: 'other' });
    expect(statusOf(ran(unrelated), ran(before))).toMatchObject({ status: 'INCONCLUSIVE', source: null });
    // It also failed before, so the pull request did not cause it.
    expect(statusOf(ran(failure(AT_LINES)), ran(failure(AT_LINES)))).toMatchObject({
      status: 'INCONCLUSIVE',
      explanation: expect.stringContaining('before this pull request'),
    });
  });

  it('does not take passing tests as proof that the code is correct', () => {
    const verdict = statusOf(ran(sandboxTest()));
    expect(verdict.status).toBe('NOT_REPRODUCED');
    expect(verdict.explanation).toContain('does not prove');
    expect(statusOf(ran(sandboxTest()), null, []).status).toBe('INCONCLUSIVE');
    expect(statusOf(ran(sandboxTest({ status: 'SKIPPED' }))).status).toBe('INCONCLUSIVE');
  });

  it('accepts a defect rule at the lines, but no style rule', () => {
    const analysis = (tool: string, rule: string, line = 9) =>
      statusOf([
        nodeProject(testStep([], { kind: 'analysis', tool, issues: [{ tool, rule, file: SERVICE, line, message: 'Problem.' }] })),
      ]).status;
    expect(analysis('ESLint', 'no-undef')).toBe('PARTIALLY_VERIFIED');
    expect(analysis('mypy', 'arg-type')).toBe('PARTIALLY_VERIFIED');
    expect(analysis('ESLint', 'semi')).toBe('INCONCLUSIVE');
    expect(analysis('Ruff', 'E501')).toBe('INCONCLUSIVE');
    expect(analysis('Checkstyle', 'FinalParametersCheck')).toBe('INCONCLUSIVE');
    expect(analysis('ESLint', 'no-undef', 40)).toBe('INCONCLUSIVE');
  });

  it('says when nothing could be executed', () => {
    const install = testStep([], { kind: 'install', tool: 'npm ci', outcome: 'FAILED' });
    expect(statusOf([nodeProject(install)])).toMatchObject({ status: 'EXECUTION_FAILED', explanation: expect.stringContaining('npm ci') });
    expect(statusOf([nodeProject(testStep([], { outcome: 'TIMEOUT' }))]).status).toBe('EXECUTION_FAILED');
    expect(statusOf([nodeProject(testStep([], { outcome: 'OUT_OF_MEMORY' }))]).status).toBe('EXECUTION_FAILED');
    expect(statusOf([{ ...nodeProject(), root: 'other' }]).status).toBe('INCONCLUSIVE');
  });

  it('uses the innermost project of a file', () => {
    const outer = nodeProject(testStep([failure(AT_LINES)]));
    const inner = { ...nodeProject(testStep([sandboxTest()])), root: 'src' };
    expect(statusOf([outer, inner]).status).toBe('NOT_REPRODUCED');
  });
});

describe('linesNamedIn', () => {
  it.each([
    ['at x (/work/src/pay/service.ts:12:5)', 'pay/service.ts', [12]],
    ['  File "pay/service.py", line 7, in charge', 'pay/service.py', [7]],
    ['at com.acme.Pay.charge(Pay.java:33)', 'src/main/java/com/acme/Pay.java', [33]],
    ['.\\src\\pay.ts:4', 'src/pay.ts', [4]],
    ['other/service.ts:9', 'pay/service.ts', []],
    ['at repay.ts:9 and pay.tsx:3', 'src/pay.ts', []],
  ])('%s', (output, path, lines) => {
    expect(linesNamedIn(output, path)).toEqual(lines);
  });
});
