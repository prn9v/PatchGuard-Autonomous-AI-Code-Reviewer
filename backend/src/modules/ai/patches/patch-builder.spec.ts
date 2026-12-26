import { applyPatch } from 'diff';
import { FILES, FIX, SERVICE } from '../../../../test/support/payment-repo';
import { buildPatch } from './patch-builder';

const content = FILES[SERVICE]!;
const edit = FIX.edits[0]!;
const reasonOf = (overrides: Partial<typeof edit>, path = SERVICE, text = content) => {
  const result = buildPatch(path, text, [{ ...edit, ...overrides }]);
  return result.ok ? null : result.reason;
};

describe('buildPatch', () => {
  it('writes a unified diff that applies to the file', () => {
    const result = buildPatch(SERVICE, content, [edit]);
    if (!result.ok) throw new Error(result.reason);
    const { unifiedDiff, originalCode, suggestedCode, startLine, endLine } = result.patch;
    expect(unifiedDiff.split('\n').slice(0, 3)).toEqual([`--- a/${SERVICE}`, `+++ b/${SERVICE}`, '@@ -6,6 +6,7 @@']);
    expect(unifiedDiff).toContain("+    if (payment.status !== 'PENDING')");
    expect(applyPatch(content, unifiedDiff)).toContain("if (payment.status !== 'PENDING')");
    expect({ originalCode, suggestedCode, startLine, endLine }).toEqual({
      originalCode: edit.original,
      suggestedCode: edit.replacement,
      startLine: 9,
      endLine: 9,
    });
  });

  it('combines several edits and covers everything between them', () => {
    const result = buildPatch(SERVICE, content, [
      { startLine: 11, endLine: 11, original: '    return payment;', replacement: '' },
      edit,
    ]);
    expect(result).toMatchObject({ ok: true, patch: { startLine: 9, endLine: 11 } });
    if (result.ok) expect(result.patch.suggestedCode.split('\n')).toHaveLength(3);
  });

  it('keeps Windows line endings', () => {
    const windows = content.replace(/\n/g, '\r\n');
    const result = buildPatch(SERVICE, windows, [edit]);
    if (!result.ok) throw new Error(result.reason);
    const patched = applyPatch(windows, result.patch.unifiedDiff, { autoConvertLineEndings: false });
    expect(patched && patched.replace(/\r\n/g, '').includes('\n')).toBe(false);
  });

  it.each([
    ['other code than the file has', { original: '    await charge(1);' }, /do not contain/],
    ['lines that do not exist', { startLine: 90, endLine: 91 }, /do not exist/],
    ['no change', { replacement: edit.original }, /changes nothing/],
    ['a syntax error', { replacement: '    await charge(payment.amount;' }, /syntax error/],
    ['a hidden credential', { replacement: "    login('[REDACTED]');" }, /credential/],
    ['a new credential', { replacement: "    const password = 'super-secret-value';" }, /credential/],
    ['a huge change', { replacement: 'a();\n'.repeat(200) }, /at most/],
  ])('refuses %s', (_name, overrides, reason) => {
    expect(reasonOf(overrides)).toMatch(reason);
  });

  it('refuses files that must not change or that it cannot check', () => {
    expect(reasonOf({}, '.env')).toMatch(/must not be changed/);
    expect(reasonOf({}, 'dist/a.ts')).toMatch(/must not be changed/);
    expect(reasonOf({}, 'schema.prisma')).toMatch(/cannot check the syntax/);
    expect(buildPatch(SERVICE, content, [edit, edit])).toMatchObject({ ok: false, reason: 'The edits overlap.' });
    expect(buildPatch(SERVICE, content, [])).toMatchObject({ ok: false });
  });
});
