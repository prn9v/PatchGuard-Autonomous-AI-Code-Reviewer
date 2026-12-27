import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { ReviewEvent } from '../../../shared/constants/reviews';
import { PLANNER_PROMPT } from '../prompts/prompts';
import { type PlannerOutput, plannerOutputSchema } from '../schemas/agent-output.schemas';
import type {
  ChangedFile,
  DetectedSymbol,
  InvestigationTaskState,
  ParsedHunk,
  RiskSignal,
} from '../state/investigation.types';
import type { PatchGuardState } from '../state/patchguard.state';
import { type CodeOutline, findSymbol, symbolAt } from '../tools/code-parser';
import { ContextBuilder, renderHunks } from '../tools/context-builder';
import { newPositionOf, overlaps, parsePatch, touchedRanges } from '../tools/diff-parser';
import { isGeneratedPath, isNonCodePath, isTestPath, languageOf } from '../tools/languages';
import { isSecretPath, redactSecrets } from '../tools/redaction';
import { type AnalyzedFile, assessRisks, findRiskSignals, PRIORITY_RANK } from '../tools/risk-rules';
import type { AgentContext, AgentResult, InvestigationAgent, PullRequestContext } from './agent';
import { saveTasks } from './task-records';

const MAX_CHANGED_LINES_PER_FILE = 3_000;
type PatchFile = PullRequestContext['files'][number];

/** Agent 1: reads the diff, finds what changed and decides what to investigate. */
@Injectable()
export class DiffPlannerAgent implements InvestigationAgent {
  readonly name = 'Diff & Context Planner';
  readonly startEvent = ReviewEvent.DiffAnalysisStarted;

  async run(state: PatchGuardState, context: AgentContext): Promise<AgentResult> {
    const { pullRequest, limits } = context;
    const analyzed = await analyzeFiles(pullRequest.files, context);
    const changedFiles = analyzed.map(({ file }) => file);
    const parsedHunks = analyzed.flatMap(({ hunks }) => hunks);
    const detectedSymbols = analyzed.flatMap(detectSymbols);
    const riskSignals = findRiskSignals(analyzed);
    const reviewable = changedFiles.filter(({ skipReason }) => skipReason === null);

    let tasks: InvestigationTaskState[] = [];
    if (reviewable.length > 0) {
      const plan = await context.gemini.generate({
        schema: plannerOutputSchema,
        system: PLANNER_PROMPT,
        prompt: buildPrompt(context, reviewable, parsedHunks, detectedSymbols, riskSignals),
        meter: context.meter,
        signal: context.signal,
      });
      tasks = createTasks(plan, reviewable, detectedSymbols, riskSignals, limits.maxTasks);
    }

    return {
      update: {
        changedFiles,
        parsedHunks,
        detectedSymbols,
        riskSignals,
        riskCategories: assessRisks(riskSignals, detectedSymbols),
        investigationTasks: tasks,
        iterationCount: 1,
        workflowStatus: 'EXPLORING',
      },
      input: `${changedFiles.length} changed files, ${reviewable.length} to review`,
      output: `${detectedSymbols.length} changed ${detectedSymbols.length === 1 ? 'symbol' : 'symbols'}, ${riskSignals.length} risk signals, ${tasks.length} tasks`,
      persist: (tx) => saveTasks(tx, state.reviewId, 1, tasks),
    };
  }
}

/** The part of planning that needs no model. */
export async function analyzeFiles(files: PatchFile[], { reader, limits }: Pick<AgentContext, 'reader' | 'limits'>): Promise<AnalyzedFile[]> {
  // Code before tests, larger changes first, so that the limit cuts off the least important files.
  const ordered = [...files].sort(
    (a, b) =>
      Number(isTestPath(a.filename)) - Number(isTestPath(b.filename)) ||
      b.additions + b.deletions - (a.additions + a.deletions),
  );
  let reviewable = 0;
  const planned = ordered.map((file) => {
    let skipReason = reasonToSkip(file);
    if (!skipReason && reviewable >= limits.maxChangedFiles) skipReason = 'Over the limit of files per review';
    if (!skipReason) reviewable += 1;
    return { file, skipReason };
  });
  return Promise.all(
    planned.map(async ({ file, skipReason }) => {
      const hunks = skipReason ? [] : parsePatch(file.filename, file.patch ?? '').map(redactHunk);
      const source = skipReason || file.status === 'removed' ? null : await reader.read(file.filename);
      const outline = source?.outline ?? null;
      const changed: ChangedFile = {
        filePath: file.filename,
        previousPath: file.previousFilename,
        status: file.status,
        language: languageOf(file.filename),
        additions: file.additions,
        deletions: file.deletions,
        imports: [...new Set(outline?.imports.map(({ source: from }) => from) ?? [])].slice(0, 100),
        routes: affectedRoutes(outline, hunks),
        skipReason,
      };
      return { file: changed, hunks, outline };
    }),
  );
}

function reasonToSkip({ filename, patch, additions, deletions }: PatchFile): string | null {
  if (isSecretPath(filename)) return 'May contain secrets';
  if (isGeneratedPath(filename)) return 'Generated file';
  if (isNonCodePath(filename)) return 'Not code';
  if (patch === null) return 'GitHub provides no text diff';
  if (additions + deletions > MAX_CHANGED_LINES_PER_FILE) return 'Too many changed lines';
  return null;
}

function redactHunk(hunk: ParsedHunk): ParsedHunk {
  const redact = (lines: ParsedHunk['added']) => {
    const texts = redactSecrets(lines.map(({ text }) => text).join('\n')).split('\n');
    return lines.map(({ line }, index) => ({ line, text: (texts[index] ?? '').slice(0, 1_000) }));
  };
  return { ...hunk, added: redact(hunk.added), removed: redact(hunk.removed) };
}

function affectedRoutes(outline: CodeOutline | null, hunks: ParsedHunk[]): string[] {
  const touched = hunks.flatMap(touchedRanges);
  return (outline?.routes ?? [])
    .filter(({ line, handler }) => {
      const range = (handler && outline && findSymbol(outline, handler)) || { startLine: line, endLine: line };
      return touched.some((other) => overlaps(other, range));
    })
    .map(({ method, path }) => `${method} ${path}`.trim());
}

const DEFINITION =
  /^\s*(?:export\s+)?(?:default\s+)?(?:public\s+|private\s+|protected\s+|static\s+|final\s+|abstract\s+)*(?:async\s+)?(?:(function|def|class|interface)\s+([\w$]+)|const\s+([\w$]+)\s*=\s*(?:async\s*)?\(|(?:[\w<>[\],.?]+\s+)?(?!(?:if|for|while|switch|catch|return|new|else|await)\b)([\w$]+)\s*\([^;]*\)\s*(?::\s*[^{;]+|throws\s+[\w.,\s]+)?\{\s*$)/;

export function detectSymbols({ file, hunks, outline }: AnalyzedFile): DetectedSymbol[] {
  const { filePath } = file;
  const found = new Map<string, DetectedSymbol>();
  if (outline) {
    const added = new Set(hunks.flatMap((hunk) => hunk.added.map(({ line }) => line)));
    for (const range of hunks.flatMap(touchedRanges)) {
      for (let line = range.startLine; line <= range.endLine; line += 1) {
        const symbol = symbolAt(outline, line);
        if (!symbol || found.has(symbol.qualifiedName)) continue;
        let allAdded = true;
        for (let at = symbol.startLine; allAdded && at <= symbol.endLine; at += 1) allAdded = added.has(at);
        const route = outline.routes.find(({ handler }) => handler === symbol.qualifiedName || handler === symbol.name);
        found.set(symbol.qualifiedName, {
          filePath,
          name: symbol.name,
          qualifiedName: symbol.qualifiedName,
          kind: symbol.kind,
          change: allAdded ? 'ADDED' : 'MODIFIED',
          startLine: symbol.startLine,
          endLine: symbol.endLine,
          ...(route ? { route: `${route.method} ${route.path}`.trim() } : {}),
        });
      }
    }
  }
  if (file.language) {
    const names = new Set(outline?.symbols.map(({ name }) => name));
    for (const hunk of hunks) {
      for (const { line, text } of hunk.removed) {
        const match = DEFINITION.exec(text);
        const name = match?.[2] ?? match?.[3] ?? match?.[4];
        if (!name || names.has(name) || found.has(name)) continue;
        const at = newPositionOf(hunk, line);
        const kind = match?.[1] === 'class' || match?.[1] === 'interface' ? match[1] : 'function';
        found.set(name, { filePath, name, qualifiedName: name, kind, change: 'REMOVED', startLine: at, endLine: at });
      }
    }
  }
  return [...found.values()];
}

function buildPrompt(
  { pullRequest, limits }: AgentContext,
  files: ChangedFile[],
  hunks: ParsedHunk[],
  symbols: DetectedSymbol[],
  signals: RiskSignal[],
): string {
  const builder = new ContextBuilder(limits.maxContextTokens);
  builder.note(`Create at most ${limits.maxTasks} tasks.`);
  builder.untrusted('pull request title and description', redactSecrets(`${pullRequest.title}\n\n${pullRequest.description ?? ''}`).slice(0, 3_000));
  builder.untrusted(
    'changed files and symbols',
    files
      .map(({ filePath, status, routes }) => {
        const changed = symbols.filter((symbol) => symbol.filePath === filePath);
        return [
          `${filePath} (${status})`,
          ...changed.map(({ qualifiedName, kind, change, route }) => `  ${change} ${kind} ${qualifiedName}${route ? ` handles ${route}` : ''}`),
          ...(routes.length > 0 ? [`  routes: ${routes.join(', ')}`] : []),
        ].join('\n');
      })
      .join('\n'),
  );
  if (signals.length > 0) {
    builder.untrusted(
      'static rules',
      signals.map(({ rule, filePath, startLine, message }) => `${filePath}:${startLine} ${rule}: ${message}`).join('\n'),
    );
  }
  for (const { filePath } of files) {
    builder.untrusted(`diff of ${filePath}`, renderHunks(hunks.filter((hunk) => hunk.filePath === filePath)));
  }
  return builder.build();
}

/**
 * Keeps only tasks that point at something that changed. A static rule that
 * suggests a defect always gets a task, even if the model did not plan one.
 */
export function createTasks(
  plan: PlannerOutput,
  files: ChangedFile[],
  symbols: DetectedSymbol[],
  signals: RiskSignal[],
  maxTasks: number,
): InvestigationTaskState[] {
  const paths = new Set(files.map(({ filePath }) => filePath));
  const tasks: InvestigationTaskState[] = [];
  const add = (task: Pick<InvestigationTaskState, 'filePath' | 'symbol' | 'riskCategory' | 'hypothesis' | 'priority' | 'reason'>) => {
    const duplicate = tasks.some(
      (other) =>
        other.filePath === task.filePath &&
        other.symbol === task.symbol &&
        (other.riskCategory === task.riskCategory || other.hypothesis.toLowerCase() === task.hypothesis.toLowerCase()),
    );
    if (duplicate) return;
    const id = randomUUID();
    tasks.push({ id, originId: id, ...task, status: 'PENDING', iteration: 1, purpose: 'INVESTIGATE', requests: [] });
  };

  for (const signal of signals.filter(({ supports }) => supports.length > 0)) {
    const symbol = symbols
      .filter((candidate) => candidate.filePath === signal.filePath && overlaps(candidate, signal))
      .sort((a, b) => a.endLine - a.startLine - (b.endLine - b.startLine))[0];
    add({
      filePath: signal.filePath,
      symbol: symbol?.qualifiedName ?? null,
      riskCategory: signal.riskCategory,
      hypothesis: signal.message,
      priority: 'HIGH',
      reason: `Static rule ${signal.rule}, line ${signal.startLine}`,
    });
  }
  for (const { filePath, symbol: name, hypothesis, ...rest } of plan.tasks) {
    if (!paths.has(filePath) || hypothesis.length < 10) continue;
    const inFile = symbols.filter((symbol) => symbol.filePath === filePath);
    const symbol =
      inFile.find(({ qualifiedName }) => qualifiedName === name) ??
      inFile.find((candidate) => candidate.name === name.split(/[.#:]/).at(-1));
    add({ filePath, symbol: symbol?.qualifiedName ?? null, hypothesis, ...rest });
  }
  return tasks.sort((a, b) => PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority]).slice(0, maxTasks);
}
