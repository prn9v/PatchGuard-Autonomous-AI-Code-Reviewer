import type { InvestigationLimits } from '../../../config/configuration';
import type { GithubTreeResponse } from '../../github/github.types';
import type { PullRequestRef } from '../../github/github-api.service';
import { RepositoryReader } from '../../ai/tools/repository-reader';
import type { BenchmarkFixture } from '../benchmark/fixture';

export const FIXTURE_REF: PullRequestRef = { installationId: 0n, fullName: 'benchmark/fixture', number: 1 };
const MAX_SEARCH_RESULTS = 20;

/** Answers the questions that the agents ask GitHub from the files of a fixture. */
export function readerFor({ baseFiles, headFiles, headCommit, changedFiles }: BenchmarkFixture, limits: InvestigationLimits): RepositoryReader {
  const tree = [...headFiles].map(([path, text]) => ({ path, type: 'blob', mode: '100644', size: Buffer.byteLength(text) }));
  const source = {
    getTree: () => Promise.resolve({ tree, truncated: false } as GithubTreeResponse),
    getFileContent: (_ref: unknown, path: string) => Promise.resolve(headFiles.get(path) ?? ''),
    // Like GitHub, which searches only the default branch.
    searchCode: (_ref: unknown, term: string) =>
      Promise.resolve([...baseFiles].filter(([, text]) => text.includes(term)).map(([path]) => path).slice(0, MAX_SEARCH_RESULTS)),
  };
  return new RepositoryReader(source, FIXTURE_REF, headCommit, limits, new Set(changedFiles));
}
