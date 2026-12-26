import { CHANGED_FILES, SERVICE } from '../../../test/support/payment-repo';
import { neutralize } from './markdown';
import { composeReview, type PublishableFinding, type PublishablePatch, type ReviewContent } from './review-composer';

const finding = (overrides: Partial<PublishableFinding> = {}): PublishableFinding => ({
  id: 'f1',
  title: 'Missing Authorization Check',
  severity: 'HIGH',
  filePath: SERVICE,
  lineNumber: 8,
  endLine: 9,
  description: 'Anyone can charge a payment.',
  evidence: [{ filePath: SERVICE, startLine: 9, endLine: 9, quote: 'await charge(payment.amount);', source: 'HEAD' }],
  impact: 'Customers pay twice.',
  suggestedFix: 'Check the owner.',
  confidence: 0.8,
  verificationStatus: 'POTENTIAL',
  status: 'ACCEPTED',
  editedAt: null,
  ...overrides,
});
const compose = (content: Partial<ReviewContent>) =>
  composeReview({ findings: [finding()], verifications: [], patches: [], files: CHANGED_FILES, minConfidence: 0.5, ...content });
const patch: PublishablePatch = {
  findingId: 'f1',
  filePath: SERVICE,
  startLine: 9,
  endLine: 9,
  suggestedCode: '    check();',
  unifiedDiff: '--- a\n+++ b\n@@ -9 +9 @@\n-x\n+    check();\n',
};

describe('composeReview', () => {
  it('writes an inline comment on lines of the diff', () => {
    const { comments, body, inSummary } = compose({
      verifications: [{ findingId: 'f1', status: 'VERIFIED', explanation: 'The test “x” fails.' }],
    });
    expect(comments).toMatchObject([{ path: SERVICE, start_line: 8, start_side: 'RIGHT', line: 9, side: 'RIGHT' }]);
    expect(comments[0]!.body).toMatch(/^\*\*\[HIGH\] Missing Authorization Check\*\*/);
    for (const part of ['**Description:**', '**Evidence:**', '**Suggested Fix:**', 'verified by a test']) {
      expect(comments[0]!.body).toContain(part);
    }
    expect(inSummary).toEqual([]);
    expect(body).toContain('## PatchGuard Automated Review');
    expect(body).toContain('- **Total findings:** 1\n- **Critical:** 0\n- **High:** 1\n- **Medium:** 0\n- **Low:** 0');
    expect(body).toContain('- 1 verified by a test');
  });

  it.each([
    ['lines outside of the diff', { lineNumber: 40, endLine: 41 }],
    ['a file that is not part of the pull request', { filePath: 'src/other.ts' }],
  ])('describes %s in the summary instead of inventing a position', (_name, overrides) => {
    const { comments, body, inSummary } = compose({ findings: [finding(overrides)] });
    expect(comments).toEqual([]);
    expect(inSummary).toEqual(['f1']);
    expect(body).toContain('Findings outside of the diff');
    expect(body).toContain('[HIGH] Missing Authorization Check');
  });

  it('cuts a finding to the lines that the diff shows', () => {
    // The hunk covers lines 6 to 13.
    expect(compose({ findings: [finding({ lineNumber: 12, endLine: 30 })] }).comments).toMatchObject([{ start_line: 12, line: 13 }]);
    const [single] = compose({ findings: [finding({ lineNumber: 13, endLine: 30 })] }).comments;
    expect(single).toMatchObject({ line: 13 });
    expect(single).not.toHaveProperty('start_line');
  });

  it('does not publish speculation', () => {
    const weak = { confidence: 0.3 };
    const count = (content: Partial<ReviewContent>) => compose(content).comments.length;
    expect(compose({ findings: [finding(weak)] })).toMatchObject({ comments: [], withheld: [{ findingId: 'f1' }] });
    expect(count({ findings: [finding({ evidence: [] })] })).toBe(0);
    expect(count({ findings: [finding({ verificationStatus: 'INSUFFICIENT_EVIDENCE' })] })).toBe(0);
    expect(count({ findings: [finding({ ...weak, verificationStatus: 'CONFIRMED' })] })).toBe(1);
    expect(count({ findings: [finding({ ...weak, editedAt: new Date() })] })).toBe(1);
    expect(count({ findings: [finding(weak)], verifications: [{ findingId: 'f1', status: 'PARTIALLY_VERIFIED', explanation: '' }] })).toBe(1);
  });

  it('adds an approved patch as a suggestion on exactly its lines, or as a diff', () => {
    const [inside] = compose({ patches: [patch] }).comments;
    expect(inside).toMatchObject({ line: 9 });
    expect(inside).not.toHaveProperty('start_line');
    expect(inside!.body).toContain('```suggestion\n    check();\n```');
    const [outside] = compose({ patches: [{ ...patch, startLine: 1 }] }).comments;
    expect(outside).toMatchObject({ start_line: 8, line: 9 });
    expect(outside!.body).toContain('```diff');
  });

  it('stays below the size limit of GitHub', () => {
    const findings = Array.from({ length: 80 }, (_, index) => finding({ id: `f${index}`, filePath: 'x.ts', description: 'long '.repeat(400) }));
    const { body } = compose({ findings });
    expect(body.length).toBeLessThan(65_536);
    expect(body).toContain('more findings did not fit');
  });
});

describe('neutralize', () => {
  it('takes away what GitHub would act on, but not from code', () => {
    const text = neutralize('@octocat fixes #12 <img src=x> [a](https://evil.example)\n`@Get() <T>`\n```ts\n@Post() #1\n```\n@team');
    expect(text).not.toMatch(/@octocat|#12|<img|\]\(|https:\/\/|@team/);
    expect(text).toContain('`@Get() <T>`');
    expect(text).toContain('@Post() #1');
  });
  it('closes a code block that was left open', () => {
    expect(neutralize('a\n```ts\nb')).toBe('a\n```ts\nb\n```');
  });
});
