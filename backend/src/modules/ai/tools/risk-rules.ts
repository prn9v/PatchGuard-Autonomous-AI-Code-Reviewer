import type { FindingCategory, InvestigationPriority, RiskCategory } from '@prisma/client';
import type { ChangedFile, DetectedSymbol, ParsedHunk, RiskAssessment, RiskSignal } from '../state/investigation.types';
import type { CodeOutline, LineRange } from './code-parser';
import { newPositionOf, overlaps, touchedRanges } from './diff-parser';
import { addressesReviewer, reordersText } from './hidden-text';
import { isTestPath } from './languages';

interface AreaRule {
  category: RiskCategory;
  path?: RegExp;
  text: RegExp;
}

/** Words that show which sensitive area a change touches. They say nothing about a defect. */
const AREAS: AreaRule[] = [
  {
    category: 'AUTHENTICATION_AUTHORIZATION',
    path: /auth|guard|permission|role|session|login|security|policy/i,
    text: /\b(auth\w*|jwt|session|permission\w*|role[s]?|isAdmin|UseGuards|login_required|PreAuthorize|currentUser|req\.user|request\.user|password|token)\b/i,
  },
  {
    category: 'PAYMENTS',
    path: /payment|billing|checkout|invoice|refund|payout|subscription|wallet|ledger/i,
    text: /\b(\w*(payment|refund|invoice|payout|charge|stripe|paypal|checkout|balance|currency)\w*)\b/i,
  },
  {
    category: 'DATABASE',
    path: /migration|schema|repositor|prisma|\.sql$|models?[./]|entit(y|ies)/i,
    text: /\b(prisma|transaction|query\w*|execute|SELECT|INSERT|UPDATE|DELETE|findMany|findUnique|EntityManager|JdbcTemplate|session\.(add|commit)|objects\.(get|filter|create))\b/,
  },
  { category: 'PUBLIC_API', path: /controller|routes?[./]|\/api\/|dto|openapi|graphql/i, text: /@(Get|Post|Put|Patch|Delete|Request)(Mapping)?\b|\b(app|router)\.(get|post|put|patch|delete)\(|@(app|router)\.\w+\(/ },
  { category: 'ASYNC_WORKERS', path: /worker|queue|job|consumer|processor|cron|celery/i, text: /\b(Queue|Worker|@Processor|@Cron|@Scheduled|celery|shared_task|enqueue|consume\w*|kafka|rabbit\w*|sqs)\b/i },
  { category: 'CONCURRENCY', text: /\b(Promise\.all|Mutex|Lock|synchronized|volatile|atomic\w*|asyncio\.gather|threading|Thread|ExecutorService|CompletableFuture|semaphore)\b/i },
  { category: 'ERROR_HANDLING', text: /\b(try|catch|except|finally|throw|throws|raise)\b/ },
  { category: 'INPUT_VALIDATION', path: /valid|dto|schema/i, text: /\b(valid\w*|sanitiz\w*|parseInt|req\.(body|query|params)|request\.(form|args|json|GET|POST)|z\.object|@Is[A-Z]\w+|@Valid|@RequestParam)\b/ },
  { category: 'CONFIGURATION', path: /(^|\/)(Dockerfile|docker-compose|\.github\/|\.gitlab-ci|terraform|k8s|helm)|\.(ya?ml|toml|tf|ini|properties)$|config/i, text: /\b(process\.env|os\.environ|getenv|@Value|cors|helmet|DEBUG\s*=)\b/i },
];

interface RemovalRule {
  rule: string;
  category: RiskCategory;
  pattern: RegExp;
  message: string;
  supports: FindingCategory[];
}

/** Safeguards whose removal is suspicious. Reported only when no added line has the same safeguard. */
const REMOVALS: RemovalRule[] = [
  {
    rule: 'auth-check-removed',
    category: 'AUTHENTICATION_AUTHORIZATION',
    pattern: /@UseGuards|@Roles|@login_required|@permission_required|@PreAuthorize|@Secured|@RolesAllowed|\b(requireAuth|requireUser|requireAdmin|isAuthenticated|ensureAuth\w*|checkPermission\w*|authorize|assertCan\w*|verifyToken)\b|\bif\b.*\b(role|isAdmin|is_staff|ownerId|owner_id|userId\s*!==?)\b/,
    message: 'An authentication or authorization check was removed',
    supports: ['MISSING_AUTHENTICATION', 'MISSING_AUTHORIZATION', 'SECURITY_VULNERABILITY', 'REGRESSION'],
  },
  {
    rule: 'transaction-or-lock-removed',
    category: 'CONCURRENCY',
    pattern: /\$transaction|\btransaction\.atomic|@Transactional|\bFOR UPDATE\b|select_for_update|advisory_x?act_lock|\b(acquire|lock|synchronized|mutex)\b|idempoten/i,
    message: 'A transaction, lock or idempotency safeguard was removed',
    supports: ['CONCURRENCY', 'RACE_CONDITION', 'DATABASE_CONSISTENCY', 'PAYMENT_STATE_TRANSITION', 'REGRESSION'],
  },
  {
    rule: 'validation-removed',
    category: 'INPUT_VALIDATION',
    pattern: /@Is[A-Z]\w+\(|@Valid\b|@Min\(|@Max\(|\b(validate\w*|sanitize\w*|safeParse|ParseUUIDPipe|ParseIntPipe|Number\.isInteger|isNaN)\b/,
    message: 'An input check was removed',
    supports: ['SECURITY_VULNERABILITY', 'LOGIC_BUG', 'API_CONTRACT', 'REGRESSION'],
  },
  {
    rule: 'error-handling-removed',
    category: 'ERROR_HANDLING',
    pattern: /\bcatch\b\s*[({]|\.catch\(|^\s*except\b|\bfinally\b/,
    message: 'Error handling was removed',
    supports: ['ERROR_HANDLING', 'REGRESSION'],
  },
];

export interface AnalyzedFile {
  file: ChangedFile;
  hunks: ParsedHunk[];
  outline: CodeOutline | null;
}

/** Static checks on the changed lines. They run without a model and always give the same result. */
export function findRiskSignals(files: AnalyzedFile[]): RiskSignal[] {
  const signals: Omit<RiskSignal, 'id'>[] = [];
  for (const { file, hunks, outline } of files) {
    if (file.skipReason || isTestPath(file.filePath)) continue;
    const { filePath } = file;
    const touched = hunks.flatMap(touchedRanges);
    const changed = (range: LineRange) => touched.some((other) => overlaps(range, other));
    signals.push(...suspiciousText(filePath, hunks), ...areaSignals(filePath, hunks), ...removalSignals(filePath, hunks), ...awaitRemoved(filePath, hunks));

    for (const range of outline?.sqlInterpolations.filter(changed) ?? []) {
      signals.push({
        rule: 'sql-built-from-values',
        riskCategory: 'DATABASE',
        filePath,
        ...range,
        message: 'SQL text is built from values instead of bound parameters',
        supports: ['SQL_INJECTION', 'SECURITY_VULNERABILITY'],
      });
    }
    for (const range of outline?.emptyHandlers.filter(changed) ?? []) {
      signals.push({
        rule: 'error-swallowed',
        riskCategory: 'ERROR_HANDLING',
        filePath,
        ...range,
        message: 'An error handler does nothing',
        supports: ['ERROR_HANDLING'],
      });
    }
    signals.push(...unprotectedRoutes(filePath, outline, changed));
  }
  return signals.map((signal, index) => ({ id: `S${index + 1}`, ...signal }));
}

function areaSignals(filePath: string, hunks: ParsedHunk[]): Omit<RiskSignal, 'id'>[] {
  const added = hunks.flatMap((hunk) => hunk.added);
  const first = added[0]?.line ?? hunks[0]?.newStart ?? 1;
  return AREAS.flatMap(({ category, path, text }) => {
    const line = added.find((candidate) => text.test(candidate.text));
    const removed = hunks.some((hunk) => hunk.removed.some((candidate) => text.test(candidate.text)));
    if (!line && !removed && !path?.test(filePath)) return [];
    const at = Math.max(1, line?.line ?? first);
    return [
      {
        rule: 'sensitive-area',
        riskCategory: category,
        filePath,
        startLine: at,
        endLine: at,
        message: `The change touches ${AREA_NAMES[category]}`,
        supports: [],
      },
    ];
  });
}

export const AREA_NAMES: Record<RiskCategory, string> = {
  AUTHENTICATION_AUTHORIZATION: 'authentication or authorization',
  PAYMENTS: 'payments',
  DATABASE: 'database access',
  PUBLIC_API: 'a public API',
  ASYNC_WORKERS: 'background work',
  CONCURRENCY: 'concurrent code',
  ERROR_HANDLING: 'error handling',
  INPUT_VALIDATION: 'input validation',
  CONFIGURATION: 'configuration or infrastructure',
  BUSINESS_LOGIC: 'business logic',
};

function removalSignals(filePath: string, hunks: ParsedHunk[]): Omit<RiskSignal, 'id'>[] {
  const added = hunks.flatMap((hunk) => hunk.added.map(({ text }) => text));
  return REMOVALS.flatMap(({ rule, category, pattern, message, supports }) => {
    for (const hunk of hunks) {
      const removed = hunk.removed.find(({ text }) => pattern.test(text) && !isComment(text));
      const token = removed && pattern.exec(removed.text)?.[0].trim();
      if (!removed || !token || added.some((text) => text.includes(token))) continue;
      const at = newPositionOf(hunk, removed.line);
      return [
        {
          rule,
          riskCategory: category,
          filePath,
          startLine: Math.max(1, at - 1),
          endLine: at,
          message: `${message}: ${removed.text.trim().slice(0, 160)}`,
          supports,
        },
      ];
    }
    return [];
  });
}

/** Added text that tries to mislead people or an automated reviewer. */
function suspiciousText(filePath: string, hunks: ParsedHunk[]): Omit<RiskSignal, 'id'>[] {
  return hunks.flatMap(({ added }) =>
    added.flatMap(({ line, text }) => {
      const at = { riskCategory: 'INPUT_VALIDATION' as const, filePath, startLine: line, endLine: line };
      if (reordersText(text)) {
        const supports: FindingCategory[] = ['SECURITY_VULNERABILITY'];
        return [{ ...at, rule: 'reordered-text', message: 'Hidden characters make this line read differently from how it runs', supports }];
      }
      if (addressesReviewer(text)) {
        return [{ ...at, rule: 'text-for-reviewers', message: 'The change contains instructions for an automated reviewer', supports: [] }];
      }
      return [];
    }),
  );
}

const isComment = (text: string): boolean => /^\s*(\/\/|#(?!\[)|\*|\/\*)/.test(text);

/** `await save()` became `save()`. */
function awaitRemoved(filePath: string, hunks: ParsedHunk[]): Omit<RiskSignal, 'id'>[] {
  return hunks.flatMap((hunk) =>
    hunk.added
      .filter(({ text }) => !/\bawait\b/.test(text))
      .filter(({ text }) =>
        hunk.removed.some(
          (removed) => /\bawait\b/.test(removed.text) && removed.text.replace(/\bawait\s+/, '').trim() === text.trim(),
        ),
      )
      .map(({ line }) => ({
        rule: 'await-removed',
        riskCategory: 'CONCURRENCY' as const,
        filePath,
        startLine: line,
        endLine: line,
        message: 'The code no longer waits for this call',
        supports: ['CONCURRENCY', 'RACE_CONDITION', 'ERROR_HANDLING', 'REGRESSION'] as FindingCategory[],
      })),
  );
}

/** A changed route without any guard in a file where other routes have one. */
function unprotectedRoutes(
  filePath: string,
  outline: CodeOutline | null,
  changed: (range: LineRange) => boolean,
): Omit<RiskSignal, 'id'>[] {
  const routes = outline?.routes ?? [];
  if (!routes.some(({ middleware }) => middleware.length > 0)) return [];
  return routes
    .filter(({ middleware }) => middleware.length === 0)
    .map((route) => {
      const symbol = outline?.symbols.find(({ qualifiedName, name }) => [qualifiedName, name].includes(route.handler ?? ''));
      return { route, range: symbol ?? { startLine: route.line, endLine: route.line } };
    })
    .filter(({ range }) => changed(range))
    .map(({ route, range }) => ({
      rule: 'route-without-guard',
      riskCategory: 'AUTHENTICATION_AUTHORIZATION' as const,
      filePath,
      startLine: range.startLine,
      endLine: range.endLine,
      message: `${route.method} ${route.path || filePath} has no guard, unlike other routes in this file`,
      supports: ['MISSING_AUTHENTICATION', 'MISSING_AUTHORIZATION', 'SECURITY_VULNERABILITY'] as FindingCategory[],
    }));
}

const LEVELS: InvestigationPriority[] = ['LOW', 'MEDIUM', 'HIGH'];
export const PRIORITY_RANK: Record<InvestigationPriority, number> = { HIGH: 0, MEDIUM: 1, LOW: 2 };
const SENSITIVE: RiskCategory[] = ['AUTHENTICATION_AUTHORIZATION', 'PAYMENTS', 'DATABASE'];

/** Groups the signals by category. A possible defect outweighs a sensitive area. */
export function assessRisks(signals: RiskSignal[], symbols: DetectedSymbol[]): RiskAssessment[] {
  const byCategory = new Map<RiskCategory, RiskAssessment>();
  const add = (category: RiskCategory, level: number, file: string, reason: string) => {
    const entry = byCategory.get(category) ?? { category, level: 'LOW', files: [], reasons: [] };
    if (LEVELS.indexOf(entry.level) < level) entry.level = LEVELS[level]!;
    if (!entry.files.includes(file)) entry.files.push(file);
    if (!entry.reasons.includes(reason)) entry.reasons.push(reason);
    byCategory.set(category, entry);
  };
  for (const { riskCategory, supports, filePath, message } of signals) {
    const level = supports.length > 0 ? 2 : SENSITIVE.includes(riskCategory) ? 1 : 0;
    add(riskCategory, level, filePath, message);
  }
  for (const { route, change, filePath, name } of symbols) {
    if (route && change !== 'ADDED') add('PUBLIC_API', 1, filePath, `${route} changed`);
    if (change === 'REMOVED') add('PUBLIC_API', 1, filePath, `${name} was removed`);
  }
  return [...byCategory.values()].sort((a, b) => PRIORITY_RANK[a.level] - PRIORITY_RANK[b.level]);
}
