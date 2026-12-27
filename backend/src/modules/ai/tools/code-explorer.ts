import { posix } from 'node:path';
import type { InvestigationLimits } from '../../../config/configuration';
import type {
  CodeRelation,
  ContextRequest,
  DetectedSymbol,
  ExploredFile,
  InvestigationTaskState,
  RelevantCode,
} from '../state/investigation.types';
import { type CallSite, type CodeSymbol, findSymbol, type LineRange, symbolAt } from './code-parser';
import { sharedDirectories } from './import-resolver';
import { extensionOf, isJavaScriptFamily, isTestPath, languageOf } from './languages';
import type { RepositoryReader, SourceFile } from './repository-reader';

const MAX_CODE_PER_TASK = 18;
const MAX_CALLEES = 8;
const MAX_CALLERS = 5;
const MAX_CANDIDATE_FILES = 8;
const MAX_TESTS = 2;
const MAX_SLICE_LINES = 250;
const FILE_HEAD_LINES = 150;
const AROUND_MENTION = 20;

/**
 * Follows the code around a changed function: callers, callees, guards, tests
 * and configuration. Everything is decided by parsing, not by a model.
 */
export class CodeExplorer {
  private readonly code = new Map<string, RelevantCode>();
  private readonly visited = new Map<string, ExploredFile>();

  constructor(
    private readonly reader: RepositoryReader,
    private readonly limits: Pick<InvestigationLimits, 'maxDepth'>,
    private readonly symbols: DetectedSymbol[],
    private readonly changedPaths: string[],
    known: { code: RelevantCode[]; files: ExploredFile[] },
  ) {
    for (const item of known.code) this.code.set(keyOf(item), { ...item, originIds: [...item.originIds] });
    for (const file of known.files) this.visited.set(file.filePath, { ...file, relations: [...file.relations] });
  }

  get relevantCode(): RelevantCode[] {
    return [...this.code.values()];
  }

  get exploredFiles(): ExploredFile[] {
    return [...this.visited.values()];
  }

  async explore(task: InvestigationTaskState): Promise<void> {
    for (const request of task.requests) await this.answer(task.originId, request);
    if (task.requests.length > 0) return;

    const file = await this.reader.read(task.filePath);
    const changed = this.symbols.find(
      ({ filePath, qualifiedName }) => filePath === task.filePath && qualifiedName === task.symbol,
    );
    if (file) this.addChangedCode(task.originId, file, changed);

    if (changed) {
      if (file && changed.change !== 'REMOVED') {
        await this.addCallees(task.originId, file, changed, 1);
        await this.addMiddleware(task, file, changed);
      }
      await this.addCallers(task.originId, task.filePath, changed, 1);
    }
    await this.addTests(task);
    await this.addConfiguration(task);
  }

  private addChangedCode(originId: string, file: SourceFile, changed: DetectedSymbol | undefined): void {
    if (changed && changed.change !== 'REMOVED') {
      this.add(originId, file, changed.qualifiedName, changed, 'changed', 0);
      return;
    }
    // A change outside any function, or a removed one: show the file from the first change on.
    const inFile = this.symbols.filter(({ filePath }) => filePath === file.path);
    const start = Math.max(1, (changed ?? inFile[0])?.startLine ?? 1);
    const from = Math.max(1, start - AROUND_MENTION);
    this.add(originId, file, posix.basename(file.path), { startLine: from, endLine: from + FILE_HEAD_LINES }, 'changed', 0);
  }

  // --- Callees ---------------------------------------------------------------

  private async addCallees(originId: string, file: SourceFile, symbol: LineRange & { qualifiedName: string }, depth: number): Promise<void> {
    if (!file.outline) return;
    const seen = new Set<string>();
    const calls = file.outline.calls.filter(({ line, expression }) => {
      if (line < symbol.startLine || line > symbol.endLine || seen.has(expression)) return false;
      seen.add(expression);
      return true;
    });
    let count = 0;
    for (const call of calls) {
      if (count >= MAX_CALLEES || this.isFull(originId)) return;
      const target = await this.resolveCall(file, call);
      if (!target || (target.file.path === file.path && target.symbol.qualifiedName === symbol.qualifiedName)) continue;
      const isNew = this.add(originId, target.file, target.symbol.qualifiedName, target.symbol, 'callee', depth);
      count += 1;
      if (isNew && depth < this.limits.maxDepth) await this.addCallees(originId, target.file, target.symbol, depth + 1);
    }
  }

  private async resolveCall(file: SourceFile, { name, expression }: CallSite): Promise<{ file: SourceFile; symbol: CodeSymbol } | null> {
    const parts = expression.replace(/^new\s+/, '').split(/\??\.|\(/).map((part) => part.trim());
    const own = ['this', 'self', 'cls', 'super'].includes(parts[0] ?? '');
    const receiver = own ? parts[1] : parts[0];

    if (parts.length === 1 || (own && parts.length === 2)) {
      const local = file.outline && findSymbol(file.outline, name);
      if (local) return { file, symbol: local };
    }
    if (!receiver) return null;
    // `payments.charge()`: payments is imported itself, or it is a variable of an imported type.
    for (const candidate of new Set([receiver, typeOf(file, receiver)])) {
      if (!candidate) continue;
      const target = await this.importedFile(file, candidate);
      if (!target?.outline) continue;
      const symbol =
        findSymbol(target.outline, `${candidate}.${name}`) ??
        findSymbol(target.outline, name) ??
        findSymbol(target.outline, candidate);
      if (symbol) return { file: target, symbol };
    }
    return null;
  }

  private async importedFile(file: SourceFile, name: string): Promise<SourceFile | null> {
    const match = file.outline?.imports.find(({ names }) => names.includes(name));
    if (match) {
      const path = await this.reader.resolve(match.source, file);
      return path ? this.reader.read(path) : null;
    }
    if (file.language === 'java' && /^[A-Z]/.test(name)) {
      // Classes of the same package need no import.
      return this.reader.read(posix.join(posix.dirname(file.path), `${name}.java`));
    }
    return null;
  }

  // --- Callers ---------------------------------------------------------------

  private async addCallers(originId: string, targetPath: string, target: { name: string; qualifiedName: string; kind: CodeSymbol['kind']; change?: string; route?: string }, depth: number): Promise<void> {
    let count = 0;
    for (const path of await this.callerCandidates(targetPath, target.name)) {
      if (count >= MAX_CALLERS || this.isFull(originId)) return;
      const file = await this.reader.read(path);
      if (!file?.outline || (path !== targetPath && !(await this.imports(file, targetPath)))) continue;

      for (const line of usesOf(file, target, path === targetPath)) {
        const symbol = symbolAt(file.outline, line);
        if (path === targetPath && (!symbol || symbol.qualifiedName === target.qualifiedName)) continue;
        const range = symbol ?? { startLine: Math.max(1, line - AROUND_MENTION), endLine: line + AROUND_MENTION };
        const isNew = this.add(originId, file, symbol?.qualifiedName ?? posix.basename(path), range, 'caller', depth);
        count += 1;
        if (isNew && symbol && symbol.kind !== 'class' && depth < this.limits.maxDepth) {
          await this.addCallers(originId, path, symbol, depth + 1);
        }
        if (count >= MAX_CALLERS || this.isFull(originId)) return;
      }
    }
  }

  private async callerCandidates(targetPath: string, name: string): Promise<string[]> {
    const paths = await this.reader.paths();
    const usable = (path: string) => paths.has(path) && !isTestPath(path) && sameFamily(path, targetPath);
    const found = (await this.reader.search(name)).filter(usable);
    const stem = stemOf(targetPath);
    const nearby = [...paths]
      .filter((path) => path !== targetPath && usable(path) && sharedDirectories(path, targetPath) > 0)
      .map((path) => ({
        path,
        score: sharedDirectories(path, targetPath) + (stem.length > 2 && path.toLowerCase().includes(stem) ? 5 : 0),
      }))
      .sort((a, b) => b.score - a.score || a.path.localeCompare(b.path))
      .map(({ path }) => path);
    const known = [...this.changedPaths, ...this.visited.keys()].filter(usable);
    return [...new Set([targetPath, ...known, ...found, ...nearby.slice(0, MAX_CANDIDATE_FILES)])];
  }

  private async imports(file: SourceFile, targetPath: string): Promise<boolean> {
    for (const { source } of file.outline?.imports ?? []) {
      if ((await this.reader.resolve(source, file)) === targetPath) return true;
    }
    return file.language === 'java' && posix.dirname(file.path) === posix.dirname(targetPath);
  }

  // --- Guards, tests, configuration ------------------------------------------

  private async addMiddleware(task: InvestigationTaskState, file: SourceFile, changed: DetectedSymbol): Promise<void> {
    const outline = file.outline;
    if (!outline) return;
    const symbol = findSymbol(outline, changed.qualifiedName);
    const owner = symbol?.parent ? findSymbol(outline, symbol.parent) : undefined;
    const names = new Set([
      ...outline.routes.filter(({ handler }) => handler === changed.qualifiedName || handler === changed.name).flatMap(({ middleware }) => middleware),
      ...[...(owner?.decorators ?? []), ...(symbol?.decorators ?? [])].flatMap((text) => text.match(/[A-Za-z_]\w*/g) ?? []),
    ]);
    for (const name of names) {
      const target = await this.resolveCall(file, { name, expression: name, line: 0 });
      if (target) this.add(task.originId, target.file, target.symbol.qualifiedName, target.symbol, 'middleware', 1);
    }
    const guarded = task.riskCategory === 'AUTHENTICATION_AUTHORIZATION' || task.riskCategory === 'PUBLIC_API';
    if (!changed.route && !guarded) return;
    const paths = [...(await this.reader.paths())]
      .filter((path) => /(^|[/._-])(middleware|guards?|proxy|security|permissions?|auth)([/._-][^/]*)?\.\w+$/i.test(path))
      .filter((path) => languageOf(path) && !isTestPath(path) && sameFamily(path, file.path))
      .sort((a, b) => sharedDirectories(b, file.path) - sharedDirectories(a, file.path) || a.length - b.length);
    for (const path of paths.slice(0, 2)) await this.addFileHead(task.originId, path, 'middleware');
  }

  private async addTests(task: InvestigationTaskState): Promise<void> {
    const stem = stemOf(task.filePath);
    if (stem.length < 3) return;
    const tests = [...(await this.reader.paths())]
      .filter((path) => isTestPath(path) && sameFamily(path, task.filePath) && stemOf(path) === stem)
      .sort((a, b) => sharedDirectories(b, task.filePath) - sharedDirectories(a, task.filePath));
    for (const path of tests.slice(0, MAX_TESTS)) {
      const file = await this.reader.read(path);
      if (!file) continue;
      const name = task.symbol?.split('.').at(-1);
      const mention = name ? file.lines.findIndex((text) => mentions(text, name)) : -1;
      const startLine = Math.max(1, mention + 1 - AROUND_MENTION);
      this.add(task.originId, file, posix.basename(path), { startLine, endLine: startLine + 80 }, 'test', 1);
    }
  }

  private async addConfiguration(task: InvestigationTaskState): Promise<void> {
    const pattern = CONFIGURATION[task.riskCategory];
    if (!pattern) return;
    const paths = [...(await this.reader.paths())]
      .filter((path) => pattern.test(path) && path !== task.filePath)
      .sort((a, b) => sharedDirectories(b, task.filePath) - sharedDirectories(a, task.filePath) || a.length - b.length);
    for (const path of paths.slice(0, 2)) {
      const file = await this.reader.read(path);
      if (!file) continue;
      // In a schema, the models that the changed code names are what matters.
      const source = await this.reader.read(task.filePath);
      const start = path.endsWith('.prisma') && source ? firstModelUsed(file, source) : 1;
      this.add(task.originId, file, posix.basename(path), { startLine: start, endLine: start + FILE_HEAD_LINES }, 'config', 1);
    }
  }

  // --- Requests from the model -------------------------------------------------

  private async answer(originId: string, { symbol, filePath }: ContextRequest): Promise<void> {
    const paths = await this.reader.paths();
    const name = symbol.split(/[.#:]/).at(-1)?.replace(/\W/g, '') ?? '';
    const candidates = paths.has(filePath)
      ? [filePath]
      : [
          ...this.changedPaths,
          ...this.visited.keys(),
          ...(await this.reader.search(name)).filter((path) => paths.has(path)),
          ...[...paths].filter((path) => name.length > 3 && stemOf(path) === stemOf(`${name}.x`)),
        ].slice(0, 60);
    for (const path of new Set(candidates)) {
      const file = await this.reader.read(path);
      const found = file?.outline && (findSymbol(file.outline, symbol) ?? findSymbol(file.outline, name));
      if (!file || !found) continue;
      this.add(originId, file, found.qualifiedName, found, 'requested', 1);
      return;
    }
    if (paths.has(filePath)) await this.addFileHead(originId, filePath, 'requested');
  }

  private async addFileHead(originId: string, path: string, relation: CodeRelation): Promise<void> {
    const file = await this.reader.read(path);
    if (file) this.add(originId, file, posix.basename(path), { startLine: 1, endLine: FILE_HEAD_LINES }, relation, 1);
  }

  private isFull(originId: string): boolean {
    let count = 0;
    for (const { originIds } of this.code.values()) if (originIds.includes(originId)) count += 1;
    return count >= MAX_CODE_PER_TASK;
  }

  /** Returns false when this task already had the code. */
  private add(originId: string, file: SourceFile, name: string, range: LineRange, relation: CodeRelation, depth: number): boolean {
    const explored = this.visited.get(file.path) ?? {
      filePath: file.path,
      language: file.language,
      lines: file.lines.length,
      relations: [],
    };
    if (!explored.relations.includes(relation)) explored.relations.push(relation);
    this.visited.set(file.path, explored);

    const item: RelevantCode = {
      filePath: file.path,
      name,
      startLine: range.startLine,
      endLine: Math.min(range.endLine, file.lines.length, range.startLine + (relation === 'changed' ? 1_000 : MAX_SLICE_LINES)),
      relation,
      depth,
      originIds: [originId],
    };
    const existing = this.code.get(keyOf(item));
    if (!existing) {
      this.code.set(keyOf(item), item);
      return true;
    }
    if (existing.originIds.includes(originId)) return false;
    existing.originIds.push(originId);
    return true;
  }
}

const CONFIGURATION: Partial<Record<InvestigationTaskState['riskCategory'], RegExp>> = {
  DATABASE: /(^|\/)(schema\.prisma|schema\.sql|models\.py|ormconfig\.\w+|data-source\.ts)$/,
  PAYMENTS: /(^|\/)(schema\.prisma|schema\.sql|models\.py)$/,
  CONCURRENCY: /(^|\/)(schema\.prisma|schema\.sql|models\.py)$/,
  CONFIGURATION: /(^|\/)(docker-compose\.ya?ml|application\.(ya?ml|properties)|settings\.py|config(uration)?\.\w+|Dockerfile)$/,
  ASYNC_WORKERS: /(^|\/)(celery\.py|queues?\.\w+|bull\.\w+|config(uration)?\.\w+)$/,
};

const keyOf = ({ filePath, startLine, name }: RelevantCode): string => `${filePath}#${name}@${startLine}`;
const escape = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const mentions = (text: string, name: string): boolean => new RegExp(`(?<![\\w$])${escape(name)}(?![\\w$])`).test(text);

/** Files that can call each other: the JavaScript family counts as one language. */
function sameFamily(a: string, b: string): boolean {
  const [left, right] = [languageOf(a), languageOf(b)];
  return left === right || (isJavaScriptFamily(left) && isJavaScriptFamily(right));
}

/** `src/payment.service.spec.ts`, `test_payment_service.py` and `PaymentServiceTest.java` → `paymentservice` */
export function stemOf(path: string): string {
  const extension = extensionOf(path);
  return posix
    .basename(path, extension ? `.${extension}` : '')
    .replace(/[._-]?(int-spec|e2e-spec|spec|test|tests)$/i, '')
    .replace(/^test_/, '')
    .replace(/(Test|Tests|IT)$/, '')
    .replace(/[^A-Za-z0-9]/g, '')
    .toLowerCase();
}

/** The declared type of a variable, field or constructor parameter. */
export function typeOf(file: SourceFile, variable: string): string | null {
  const name = escape(variable);
  const patterns = [
    new RegExp(`(?<![\\w$])${name}\\s*[?!]?:\\s*([A-Z]\\w*)`), // x: Type
    new RegExp(`(?<![\\w$.])([A-Z]\\w*)(?:<[^>]*>)?\\s+${name}\\s*[;=,)]`), // Type x
    new RegExp(`(?<![\\w$])${name}\\s*=\\s*(?:new\\s+)?([A-Z]\\w*)\\(`), // x = new Type(
  ];
  for (const pattern of patterns) {
    for (const line of file.lines) {
      const type = pattern.exec(line)?.[1];
      if (type) return type;
    }
  }
  return null;
}

/** Lines where a symbol is used. Functions must be called; types and removed code only need to be named. */
function usesOf(file: SourceFile, target: { name: string; kind: CodeSymbol['kind']; change?: string; route?: string }, sameFile: boolean): number[] {
  const calls = (file.outline?.calls ?? []).filter(({ name }) => name === target.name).map(({ line }) => line);
  const byName = target.kind === 'class' || target.kind === 'interface' || target.change === 'REMOVED' || Boolean(target.route);
  if (calls.length > 0 || !byName || sameFile) return calls;
  const importLines = new Set(file.outline?.imports.map(({ line }) => line));
  return file.lines
    .map((text, index) => ({ text, line: index + 1 }))
    .filter(({ text, line }) => !importLines.has(line) && mentions(text, target.name))
    .map(({ line }) => line)
    .slice(0, 3);
}

/** Where the first model that the source uses starts in a Prisma schema. */
function firstModelUsed(schema: SourceFile, source: SourceFile): number {
  const text = source.lines.join('\n').toLowerCase();
  const index = schema.lines.findIndex((line) => {
    const model = /^model\s+(\w+)/.exec(line)?.[1];
    return model !== undefined && text.includes(`.${model.toLowerCase()}.`);
  });
  return Math.max(1, index + 1);
}
