import type { InvestigationLimits } from '../../../config/configuration';
import type { GithubApiService, RepositoryRef } from '../../github/github-api.service';
import { GithubApiError } from '../../github/github-api.error';
import { type CodeOutline, parseCode } from './code-parser';
import { resolveImport } from './import-resolver';
import { isGeneratedPath, isNonCodePath, type Language, languageOf } from './languages';
import { isSecretPath, redactSecrets } from './redaction';

export interface SourceFile {
  path: string;
  language: Language | null;
  /** Lines of the new version with credentials hidden. */
  lines: string[];
  /** Null for languages without a parser. */
  outline: CodeOutline | null;
}

const BLOB_MODES = new Set(['100644', '100755']);
const MAX_SEARCHES = 6;

/**
 * Reads the repository at the reviewed commit through the GitHub API, within
 * the limits of one review. Contents are cached here for the length of one
 * run and are never written to a checkpoint.
 */
export class RepositoryReader {
  private readonly files = new Map<string, Promise<SourceFile | null>>();
  private readonly explored = new Set<string>();
  private readonly searches = new Map<string, Promise<string[]>>();
  private tree?: Promise<Map<string, number>>;
  private searchAvailable = true;
  /** True once something was left out because a limit was reached. */
  limitReached = false;

  constructor(
    private readonly github: Pick<GithubApiService, 'getTree' | 'getFileContent' | 'searchCode'>,
    private readonly ref: RepositoryRef,
    private readonly commitSha: string,
    private readonly limits: Pick<InvestigationLimits, 'maxExploredFiles' | 'maxFileBytes'>,
    /** Changed files do not count towards the exploration limit. */
    private readonly changedPaths: ReadonlySet<string>,
    /** Files read before an interruption, so that a resumed review keeps its budget. */
    alreadyExplored: Iterable<string> = [],
  ) {
    for (const path of alreadyExplored) if (!changedPaths.has(path)) this.explored.add(path);
  }

  /** Paths at the reviewed commit. */
  async paths(): Promise<ReadonlySet<string>> {
    return new Set((await this.sizes()).keys());
  }

  /** Null when the file is missing, too large, binary, generated, secret, or over budget. */
  async read(path: string): Promise<SourceFile | null> {
    if (isSecretPath(path) || isGeneratedPath(path) || isNonCodePath(path)) return null;
    const known = this.files.get(path);
    if (known) return known;

    const size = (await this.sizes()).get(path);
    if (size === undefined || size > this.limits.maxFileBytes) return null;
    // Another caller may have started the same read while the listing loaded.
    const started = this.files.get(path);
    if (started) return started;
    if (!this.changedPaths.has(path) && !this.explored.has(path)) {
      if (this.explored.size >= this.limits.maxExploredFiles) {
        this.limitReached = true;
        return null;
      }
      this.explored.add(path);
    }
    const loading = this.load(path);
    this.files.set(path, loading);
    // A failed download must not be remembered.
    loading.catch(() => this.files.delete(path));
    return loading;
  }

  /**
   * The exact text of a file, with line endings and credentials as they are.
   * It is only for checking a patch against. Never show, store or send it.
   */
  async raw(path: string): Promise<string | null> {
    // The same limits apply as for reading.
    return (await this.read(path)) && this.github.getFileContent(this.ref, path, this.commitSha);
  }

  /** Files that may mention a name. Best effort: the search quota is small and covers only the default branch. */
  async search(term: string): Promise<string[]> {
    if (!this.searchAvailable || term.length < 3) return [];
    const known = this.searches.get(term);
    if (known) return known;
    if (this.searches.size >= MAX_SEARCHES) return [];
    const search = this.github.searchCode(this.ref, term).catch((error: unknown) => {
      if (!(error instanceof GithubApiError)) throw error;
      this.searchAvailable = false;
      return [];
    });
    this.searches.set(term, search);
    return search;
  }

  async resolve(source: string, from: SourceFile): Promise<string | null> {
    if (!from.language) return null;
    return resolveImport(source, from.path, from.language, await this.paths());
  }

  private sizes(): Promise<Map<string, number>> {
    this.tree ??= this.github.getTree(this.ref, this.commitSha).then(({ tree, truncated }) => {
      if (truncated) this.limitReached = true;
      const blobs = tree.filter(({ type, mode }) => type === 'blob' && BLOB_MODES.has(mode));
      return new Map(blobs.map(({ path, size }) => [path, size ?? 0]));
    });
    return this.tree;
  }

  private async load(path: string): Promise<SourceFile | null> {
    let text: string;
    try {
      text = await this.github.getFileContent(this.ref, path, this.commitSha);
    } catch (error) {
      if (error instanceof GithubApiError && error.status === 404) return null;
      throw error;
    }
    if (text.includes('\0')) return null;
    text = redactSecrets(text.replace(/\r\n/g, '\n'));
    const language = languageOf(path);
    return { path, language, lines: text.split('\n'), outline: language ? parseCode(text, language) : null };
  }
}
