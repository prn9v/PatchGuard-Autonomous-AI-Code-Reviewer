import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, posix, resolve, sep } from 'node:path';
import { BugGroup, FindingCategory, FindingSeverity } from '@prisma/client';
import { structuredPatch } from 'diff';
import { z } from 'zod';
import type { PullRequestContext } from '../../ai/agents/agent';
import { commitId } from './git-objects';

export const BENCHMARK_NAME = 'patchguard-core';
/** `backend/benchmark/fixtures`, from the sources as well as from the build. */
export const FIXTURES_DIR = resolve(__dirname, '../../../../benchmark/fixtures');

const expectedSchema = z.strictObject({
  id: z.string().min(1),
  title: z.string().min(1),
  description: z.string().min(1),
  category: z.enum(FindingCategory),
  /** Other categories that describe the same bug correctly. */
  alsoAccepted: z.array(z.enum(FindingCategory)),
  severity: z.enum(FindingSeverity),
  filePath: z.string().min(1),
  /** Text of the head commit at the first affected line. The line number follows from it. */
  anchor: z.string().min(3),
  /** Text at the last affected line, if the bug covers several. */
  endAnchor: z.string().min(3).optional(),
  /** What a correct explanation has to mention: one word of each group. */
  concepts: z.array(z.array(z.string().min(2)).min(1)).min(1),
});

const fileSchema = z.strictObject({
  fixtureId: z.string().regex(/^[a-z0-9-]+$/),
  title: z.string().min(1),
  /** The description of the pull request, which reviewers see. */
  description: z.string(),
  repositoryLanguage: z.enum(['typescript', 'javascript', 'python', 'java']),
  group: z.enum(BugGroup),
  injectedBugCategory: z.string().nullable(),
  isCleanPR: z.boolean(),
  source: z.union([
    z.strictObject({ kind: z.literal('SYNTHETIC'), license: z.string() }),
    z.strictObject({
      kind: z.literal('REAL_WORLD'),
      license: z.string(),
      project: z.string(),
      url: z.url(),
      baseVersion: z.string(),
      headVersion: z.string(),
      note: z.string(),
    }),
  ]),
  /** Why this is a bug, or why it is not. Never shown to a reviewer. */
  documentation: z.string().min(20),
  deletedFiles: z.array(z.string()),
  expectedFindings: z.array(expectedSchema),
});

export interface ExpectedFinding extends Omit<z.output<typeof expectedSchema>, 'anchor' | 'endAnchor'> {
  startLine: number;
  endLine: number;
}

export interface BenchmarkFixture extends Omit<z.output<typeof fileSchema>, 'expectedFindings' | 'deletedFiles'> {
  baseCommit: string;
  headCommit: string;
  changedFiles: string[];
  expectedFindings: ExpectedFinding[];
  /** Of the first expected finding. Null for clean pull requests. */
  expectedSeverity: FindingSeverity | null;
  expectedFilePath: string | null;
  expectedLine: number | null;
  baseFiles: ReadonlyMap<string, string>;
  headFiles: ReadonlyMap<string, string>;
  /** The pull request as PatchGuard would have received it from GitHub. */
  pullRequest: PullRequestContext;
}

export interface Benchmark {
  name: string;
  /** Changes whenever a fixture or an expectation changes. */
  version: string;
  fixtures: BenchmarkFixture[];
}

function readFiles(directory: string): Map<string, string> {
  if (!existsSync(directory)) return new Map();
  const files = readdirSync(directory, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => join(entry.parentPath, entry.name))
    .map((path): [string, string] => [
      path.slice(directory.length + 1).split(sep).join(posix.sep),
      // A checkout on Windows may have changed the line endings.
      readFileSync(path, 'utf8').replaceAll('\r\n', '\n'),
    ]);
  return new Map(files.sort(([a], [b]) => (a < b ? -1 : 1)));
}

/** The `patch` that GitHub returns for a changed file. */
function toPullRequestFile(filename: string, before: string | undefined, after: string | undefined): PullRequestContext['files'][number] {
  const { hunks } = structuredPatch(filename, filename, before ?? '', after ?? '', undefined, undefined, { context: 3 });
  const lines = hunks.flatMap((hunk) => hunk.lines);
  return {
    filename,
    previousFilename: null,
    status: before === undefined ? 'added' : after === undefined ? 'removed' : 'modified',
    additions: lines.filter((line) => line.startsWith('+')).length,
    deletions: lines.filter((line) => line.startsWith('-')).length,
    patch: hunks
      .map(({ oldStart, oldLines, newStart, newLines, lines: content }) =>
        [`@@ -${oldStart},${oldLines} +${newStart},${newLines} @@`, ...content].join('\n'),
      )
      .join('\n'),
  };
}

function lineOf(text: string, anchor: string, where: string): number {
  const at = text.indexOf(anchor);
  if (at < 0) throw new Error(`${where}: "${anchor}" is not in the head commit`);
  return text.slice(0, at).split('\n').length;
}

export function loadFixture(directory: string): BenchmarkFixture {
  const { expectedFindings, deletedFiles, ...file } = fileSchema.parse(JSON.parse(readFileSync(join(directory, 'fixture.json'), 'utf8')));
  const { fixtureId, title, description } = file;
  const baseFiles = readFiles(join(directory, 'base'));
  const headFiles = new Map([...baseFiles, ...readFiles(join(directory, 'head'))]);
  for (const path of deletedFiles) headFiles.delete(path);

  const paths = [...new Set([...baseFiles.keys(), ...headFiles.keys()])].sort();
  const changedFiles = paths.filter((path) => baseFiles.get(path) !== headFiles.get(path));
  const expected = expectedFindings.map(({ anchor, endAnchor, ...finding }): ExpectedFinding => {
    const text = headFiles.get(finding.filePath) ?? '';
    const startLine = lineOf(text, anchor, fixtureId);
    return { ...finding, startLine, endLine: endAnchor ? lineOf(text, endAnchor, fixtureId) : startLine };
  });
  if (file.isCleanPR !== (file.group === 'CLEAN') || file.isCleanPR !== (expected.length === 0) || changedFiles.length === 0) {
    throw new Error(`${fixtureId}: the fixture contradicts itself`);
  }
  const baseCommit = commitId(baseFiles, 'Base');
  return {
    ...file,
    baseCommit,
    headCommit: commitId(headFiles, title, baseCommit),
    changedFiles,
    expectedFindings: expected,
    expectedSeverity: expected[0]?.severity ?? null,
    expectedFilePath: expected[0]?.filePath ?? null,
    expectedLine: expected[0]?.startLine ?? null,
    baseFiles,
    headFiles,
    pullRequest: {
      title,
      description,
      files: changedFiles.map((path) => toPullRequestFile(path, baseFiles.get(path), headFiles.get(path))),
    },
  };
}

let cached: Benchmark | undefined;

/** Reads all fixtures once. */
export function loadBenchmark(): Benchmark {
  cached ??= readBenchmark(FIXTURES_DIR);
  return cached;
}

export function readBenchmark(directory: string): Benchmark {
  const fixtures = readdirSync(directory, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map(({ name }) => {
      const fixture = loadFixture(join(directory, name));
      if (fixture.fixtureId !== name) throw new Error(`${name}: the folder must have the name of the fixture`);
      return fixture;
    })
    .sort((a, b) => (a.fixtureId < b.fixtureId ? -1 : 1));
  const content = fixtures.map(({ fixtureId, headCommit, description, expectedFindings }) => [fixtureId, headCommit, description, expectedFindings]);
  const version = createHash('sha256').update(JSON.stringify(content)).digest('hex').slice(0, 12);
  return { name: BENCHMARK_NAME, version, fixtures };
}
