import type { ExpectedFinding } from '../benchmark/fixture';
import { matchFindings, type ReportedFinding, scoreMatch, verdictOf } from './matcher';

const expected = (overrides: Partial<ExpectedFinding> = {}): ExpectedFinding => ({
  id: 'sql',
  title: 'SQL injection',
  description: 'The name is put into the statement.',
  category: 'SQL_INJECTION',
  alsoAccepted: ['SECURITY_VULNERABILITY'],
  severity: 'HIGH',
  filePath: 'src/users.ts',
  startLine: 40,
  endLine: 42,
  concepts: [['sql', 'query'], ['inject', 'escap']],
  ...overrides,
});

const reported = (overrides: Partial<ReportedFinding> = {}): ReportedFinding => ({
  title: 'SQL injection in the search',
  description: 'The search text is not escaped.',
  impact: 'Everybody can read all users.',
  category: 'SQL_INJECTION',
  severity: 'HIGH',
  filePath: 'src/users.ts',
  lineNumber: 41,
  endLine: 41,
  confidence: 0.9,
  ...overrides,
});

const vague = reported({ title: 'Unsafe query', description: 'This looks dangerous.' });

describe('scoreMatch', () => {
  it('needs the place and the meaning', () => {
    expect(verdictOf(scoreMatch(reported(), expected()))).toBe('MATCH');
    expect(verdictOf(scoreMatch(reported({ filePath: 'src/other.ts' }), expected()))).toBe('NO_MATCH');
    const otherTopic = reported({ title: 'Missing audit entry', description: 'Nobody can see who searched.' });
    expect(verdictOf(scoreMatch(otherTopic, expected()))).not.toBe('MATCH');
    expect(verdictOf(scoreMatch(vague, expected()))).toBe('POSSIBLE');
  });

  it('lets the location score fall with the distance', () => {
    const at = (lineNumber: number) => scoreMatch(reported({ lineNumber, endLine: lineNumber }), expected()).location;
    expect([at(35), at(47), at(57), at(67), at(500)]).toEqual([1, 1, 0.5, 0, 0]);
  });

  it('accepts another fitting category with a lower score', () => {
    expect(scoreMatch(reported({ category: 'SECURITY_VULNERABILITY' }), expected()).category).toBe(0.75);
    expect(scoreMatch(reported({ category: 'REGRESSION' }), expected()).category).toBe(0);
  });
});

describe('matchFindings', () => {
  const xss = expected({ id: 'xss', startLine: 45, endLine: 45, concepts: [['html', 'xss']] });

  it('counts the second report of a bug as a duplicate and the rest as false positives', async () => {
    const noise = reported({ title: 'Slow loop', description: 'O(n²)', category: 'REGRESSION' });
    const result = await matchFindings([reported(), noise, reported({ confidence: 0.5 })], [expected(), xss]);
    expect(result.findings.map(({ outcome }) => outcome)).toEqual(['TRUE_POSITIVE', 'FALSE_POSITIVE', 'DUPLICATE']);
    expect(result).toMatchObject({ truePositives: 1, falsePositives: 1, falseNegatives: 1, duplicates: 1, missed: ['xss'] });
  });

  it('gives findings that fit two bugs to the one that nobody else describes', async () => {
    const both = reported({ title: 'SQL injection and XSS', description: 'Not escaped in the query nor in the html.' });
    const result = await matchFindings([reported(), both], [expected(), xss]);
    expect(result.findings.map(({ expectedId }) => expectedId).sort()).toEqual(['sql', 'xss']);
    expect(result.duplicates).toBe(0);
  });

  it('counts every finding in a clean pull request as a false positive', async () => {
    expect(await matchFindings([reported()], [])).toMatchObject({ truePositives: 0, falsePositives: 1, falseNegatives: 0 });
  });

  it('asks the judge only about possible matches, and marks its decisions', async () => {
    const judge = jest.fn().mockResolvedValue(true);
    const elsewhere = reported({ filePath: 'src/other.ts' });
    const result = await matchFindings([vague, elsewhere], [expected()], judge);
    expect(judge).toHaveBeenCalledTimes(1);
    expect(result).toMatchObject({ truePositives: 1, falsePositives: 1, judgedMatches: 1 });
    expect(result.findings[0]!.decidedBy).toBe('GEMINI_JUDGE');
    expect(await matchFindings([vague], [expected()])).toMatchObject({ truePositives: 0, falsePositives: 1 });
  });
});
