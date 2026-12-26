import { parseReport } from './parse';
import { OutputBuffer } from './text';

describe('parseReport', () => {
  it('reads Jest results, also of a file that could not start', () => {
    const { tests } = parseReport(
      'jest',
      [
        JSON.stringify({
          testResults: [
            {
              name: '/work/src/api/a.test.ts',
              status: 'failed',
              assertionResults: [
                { fullName: 'pays once', status: 'failed', failureMessages: ['\u001b[31mError\u001b[0m at /work/src/api/pay.ts:9:3'] },
                { fullName: 'pays', status: 'passed', failureMessages: [] },
                { fullName: 'later', status: 'pending', failureMessages: [] },
              ],
            },
            { name: '/work/src/api/b.test.ts', status: 'failed', message: 'Cannot find module', assertionResults: [] },
          ],
        }),
      ],
      'api',
    );
    expect(tests).toEqual([
      { name: 'pays once', file: 'api/a.test.ts', status: 'FAILED', message: 'Error at api/pay.ts:9:3' },
      { name: 'pays', file: 'api/a.test.ts', status: 'PASSED', message: null },
      { name: 'later', file: 'api/a.test.ts', status: 'SKIPPED', message: null },
      { name: 'api/b.test.ts could not start', file: 'api/b.test.ts', status: 'FAILED', message: 'Cannot find module' },
    ]);
  });

  it('reads JUnit results of pytest and Surefire', () => {
    const pytest =
      '<?xml version="1.0"?><testsuites><testsuite><testcase classname="tests.test_pay" name="test_once"><failure message="assert 2 == 1">pay.py:9: AssertionError</failure></testcase><testcase classname="tests.test_pay" name="test_ok"/><testcase classname="c" name="s"><skipped message="no"/></testcase></testsuite></testsuites>';
    const surefire = '<testsuite><testcase classname="PayTest" name="once"><error>java.lang.IllegalStateException</error></testcase></testsuite>';
    expect(parseReport('junit', [pytest, surefire], '').tests).toEqual([
      { name: 'tests.test_pay > test_once', file: null, status: 'FAILED', message: 'assert 2 == 1\npay.py:9: AssertionError' },
      { name: 'tests.test_pay > test_ok', file: null, status: 'PASSED', message: null },
      { name: 'c > s', file: null, status: 'SKIPPED', message: null },
      { name: 'PayTest > once', file: null, status: 'FAILED', message: 'java.lang.IllegalStateException' },
    ]);
  });

  it('reads static analysis', () => {
    const eslint = JSON.stringify([{ filePath: '/work/src/a.ts', messages: [{ ruleId: 'no-undef', severity: 2, line: 3, message: 'x' }, { ruleId: 'semi', severity: 1, line: 4, message: 'y' }] }]);
    expect(parseReport('eslint', [eslint], '').issues).toEqual([{ tool: 'ESLint', rule: 'no-undef', file: 'a.ts', line: 3, message: 'x' }]);
    const ruff = JSON.stringify([{ code: 'F821', filename: '/work/src/py/a.py', location: { row: 7 }, message: 'Undefined name' }]);
    expect(parseReport('ruff', [ruff], 'py').issues).toEqual([{ tool: 'Ruff', rule: 'F821', file: 'py/a.py', line: 7, message: 'Undefined name' }]);
    expect(parseReport('mypy', ['a.py:3: error: Bad type  [arg-type]\na.py:4: note: x\n'], 'py').issues).toEqual([
      { tool: 'mypy', rule: 'arg-type', file: 'py/a.py', line: 3, message: 'Bad type' },
    ]);
    const checkstyle = '<checkstyle><file name="/work/src/src/main/java/A.java"><error line="2" message="m" source="com.x.EmptyBlockCheck"/></file></checkstyle>';
    expect(parseReport('checkstyle', [checkstyle], '').issues).toMatchObject([{ rule: 'EmptyBlockCheck', file: 'src/main/java/A.java', line: 2 }]);
    const spotbugs = '<BugCollection><BugInstance type="NP_NULL"><SourceLine sourcepath="p/A.java" start="5"/></BugInstance></BugCollection>';
    expect(parseReport('spotbugs', [spotbugs], 'core').issues).toMatchObject([{ rule: 'NP_NULL', file: 'core/src/main/java/p/A.java', line: 5 }]);
  });

  it('survives reports that the tested code made up', () => {
    const bomb = '<!DOCTYPE x [<!ENTITY a "aaaaaaaaaa"><!ENTITY b "&a;&a;&a;&a;&a;&a;&a;&a;">]><testsuite><testcase name="&b;"/></testsuite>';
    const external = '<!DOCTYPE x [<!ENTITY a SYSTEM "file:///etc/passwd">]><testsuite><testcase name="&a;"/></testsuite>';
    for (const content of ['', 'null', '[]', '{"testResults":5}', '<a><b>', external]) {
      for (const format of ['jest', 'junit', 'eslint', 'ruff', 'mypy', 'checkstyle', 'spotbugs'] as const) {
        const report = parseReport(format, [content], '');
        expect(JSON.stringify(report)).not.toContain('root:');
      }
    }
    expect(JSON.stringify(parseReport('junit', [bomb], '')).length).toBeLessThan(1_000);
  });
});

it('keeps the start and the end of long output', () => {
  const buffer = new OutputBuffer(4, 4);
  for (const part of ['ab', 'cdef', 'ghijkl', 'mnop']) buffer.write(Buffer.from(part));
  expect(buffer.toString()).toBe('abcd\n[8 bytes left out]\nmnop');
});
