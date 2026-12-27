import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { canProve, runProof } from '../../../../test/support/fixture-proof';
import { parsePatch } from '../../ai/tools/diff-parser';
import { type BenchmarkFixture, loadBenchmark } from './fixture';

const { fixtures, version } = loadBenchmark();
const table = fixtures.map((fixture): [string, BenchmarkFixture] => [fixture.fixtureId, fixture]);

describe('benchmark', () => {
  it('covers every kind of bug, clean pull requests and real projects', () => {
    expect(new Set(fixtures.map(({ injectedBugCategory }) => injectedBugCategory).filter(Boolean))).toEqual(
      new Set([
        'MISSING_AUTHENTICATION',
        'MISSING_AUTHORIZATION',
        'SQL_INJECTION',
        'IMPROPER_INPUT_VALIDATION',
        'SENSITIVE_DATA_EXPOSURE',
        'INCORRECT_CONDITION',
        'NULL_HANDLING',
        'BROKEN_BUSINESS_LOGIC',
        'INCORRECT_CALCULATION',
        'BROKEN_API_CONTRACT',
        'INCORRECT_DATABASE_OPERATION',
        'MISSING_ERROR_HANDLING',
        'INCORRECT_STATE_TRANSITION',
        'RACE_CONDITION',
        'UNSAFE_SHARED_STATE',
        'DUPLICATE_PROCESSING',
      ]),
    );
    expect(fixtures.filter(({ isCleanPR }) => isCleanPR).length).toBeGreaterThanOrEqual(10);
    expect(fixtures.filter(({ source }) => source.kind === 'REAL_WORLD').length).toBeGreaterThanOrEqual(5);
    expect(version).toMatch(/^[0-9a-f]{12}$/);
  });

  it.each(table)('%s expects its bugs in changed files, next to a changed line', (_id, { expectedFindings, changedFiles, pullRequest }) => {
    for (const { filePath, startLine, endLine } of expectedFindings) {
      expect(changedFiles).toContain(filePath);
      expect(endLine).toBeGreaterThanOrEqual(startLine);
      const hunks = parsePatch(filePath, pullRequest.files.find(({ filename }) => filename === filePath)!.patch!);
      expect(hunks.some(({ newStart, newLines }) => startLine < newStart + newLines && endLine >= newStart)).toBe(true);
    }
  });

  // Without this, an expected finding would only be an opinion.
  it.each(table)('%s behaves as documented when its code runs', async (_id, fixture) => {
    if (!canProve(fixture)) return console.warn(`${fixture.fixtureId}: ${fixture.repositoryLanguage} is not installed, so nothing was proven`);
    await runProof(fixture, 'base');
    if (fixture.isCleanPR) await runProof(fixture, 'head');
    else await expect(runProof(fixture, 'head')).rejects.toThrow();
  });

  it('has the commit ids that git gives to the same files', () => {
    const fixture = fixtures.find(({ fixtureId }) => fixtureId === 'real-minimist-prototype-pollution')!;
    const directory = mkdtempSync(join(tmpdir(), 'patchguard-git-'));
    const date = '1767225600 +0000';
    const person = { NAME: 'PatchGuard Benchmark', EMAIL: 'benchmark@patchguard.invalid', DATE: date };
    const env = {
      ...process.env,
      GIT_CONFIG_GLOBAL: '/dev/null',
      GIT_CONFIG_SYSTEM: '/dev/null',
      ...Object.fromEntries(Object.entries(person).flatMap(([key, value]) => [[`GIT_AUTHOR_${key}`, value], [`GIT_COMMITTER_${key}`, value]])),
    };
    const git = (...args: string[]) => execFileSync('git', args, { cwd: directory, env, encoding: 'utf8', stdio: 'pipe' }).trim();
    const commit = (files: ReadonlyMap<string, string>, message: string) => {
      for (const [path, text] of files) {
        mkdirSync(dirname(join(directory, path)), { recursive: true });
        writeFileSync(join(directory, path), text);
      }
      git('add', '--all');
      git('commit', '--quiet', '--message', message);
      return git('rev-parse', 'HEAD');
    };
    try {
      git('init', '--quiet');
      expect(commit(fixture.baseFiles, 'Base')).toBe(fixture.baseCommit);
      expect(commit(fixture.headFiles, fixture.title)).toBe(fixture.headCommit);
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  });
});
