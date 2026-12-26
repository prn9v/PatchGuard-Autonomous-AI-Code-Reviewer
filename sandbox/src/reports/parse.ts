import { posix } from 'node:path';
import { XMLParser } from 'fast-xml-parser';
import type { Issue, TestCase } from '../contract';
import type { ReportFormat } from '../projects/plan';
import { SRC } from '../projects/plan';
import { cleanOutput } from './text';

export interface Report {
  tests: TestCase[];
  issues: Issue[];
}

const MAX_MESSAGE = 4_000;
const xml = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: '',
  textNodeName: 'text',
  parseAttributeValue: false,
  parseTagValue: false,
  processEntities: true,
  isArray: (name) => ['testsuite', 'testcase', 'file', 'error', 'failure', 'BugInstance', 'SourceLine'].includes(name),
});

type Json = Record<string, unknown>;
const object = (value: unknown): Json => (typeof value === 'object' && value !== null ? (value as Json) : {});
const list = (value: unknown): Json[] => (Array.isArray(value) ? value.map(object) : []);
const text = (value: unknown): string => (typeof value === 'string' ? value : typeof value === 'number' ? String(value) : '');
const lineOf = (value: unknown): number => Math.max(1, Math.trunc(Number(value)) || 1);

const message = (value: string): string | null => cleanOutput(value).trim().slice(0, MAX_MESSAGE) || null;
/** Tools print absolute paths or paths relative to the project. */
const fileIn = (root: string, path: string): string => {
  const absolute = posix.normalize(posix.isAbsolute(path) ? path : `${SRC}/${root}/${path}`);
  return absolute.startsWith(`${SRC}/`) ? absolute.slice(SRC.length + 1) : path;
};

/**
 * Reads the files that tools wrote. The code under test ran in the same
 * container and could have written them too, so they are treated as claims:
 * anything malformed is ignored, and nothing here is trusted as a command.
 */
export function parseReport(format: ReportFormat, contents: string[], root: string): Report {
  const report: Report = { tests: [], issues: [] };
  for (const content of contents) {
    try {
      PARSERS[format](content, root, report);
    } catch {
      // A damaged report counts as no report.
    }
  }
  return report;
}

const PARSERS: Record<ReportFormat, (content: string, root: string, report: Report) => void> = {
  jest(content, root, { tests }) {
    for (const suite of list(object(JSON.parse(content)).testResults)) {
      const file = fileIn(root, text(suite.name));
      const results = list(suite.assertionResults);
      if (results.length === 0 && suite.status === 'failed') {
        tests.push({ name: `${file} could not start`, file, status: 'FAILED', message: message(text(suite.message)) });
      }
      for (const result of results) {
        const failures = Array.isArray(result.failureMessages) ? result.failureMessages.map(text).join('\n') : '';
        tests.push({
          name: text(result.fullName) || text(result.title),
          file,
          status: result.status === 'passed' ? 'PASSED' : result.status === 'failed' ? 'FAILED' : 'SKIPPED',
          message: message(failures),
        });
      }
    }
  },

  junit(content, root, { tests }) {
    const document = object(xml.parse(content));
    const visit = (suite: Json) => {
      list(suite.testsuite).forEach(visit);
      for (const test of list(suite.testcase)) {
        const failure = firstFailure(test.failure) ?? firstFailure(test.error);
        const skipped = 'skipped' in test;
        const className = text(test.classname);
        tests.push({
          name: [className, text(test.name)].filter(Boolean).join(' > '),
          file: text(test.file) ? fileIn(root, text(test.file)) : null,
          status: failure ? 'FAILED' : skipped ? 'SKIPPED' : 'PASSED',
          message: failure ? message([text(failure.message), text(failure.text)].filter(Boolean).join('\n')) : null,
        });
      }
    };
    visit(object(document.testsuites));
    visit(document);
  },

  eslint(content, root, { issues }) {
    for (const file of list(JSON.parse(content))) {
      for (const item of list(file.messages)) {
        // 2 is an error. Warnings are mostly style.
        if (item.severity !== 2) continue;
        issues.push(issue('ESLint', text(item.ruleId), fileIn(root, text(file.filePath)), item.line, text(item.message)));
      }
    }
  },

  ruff(content, root, { issues }) {
    for (const item of list(JSON.parse(content))) {
      issues.push(issue('Ruff', text(item.code), fileIn(root, text(item.filename)), object(item.location).row, text(item.message)));
    }
  },

  mypy(content, root, { issues }) {
    for (const [, file, line, detail, rule] of content.matchAll(/^(.+?\.pyi?):(\d+):(?:\d+:)? error: (.+?)(?:\s+\[([\w-]+)\])?$/gm)) {
      issues.push(issue('mypy', rule ?? '', fileIn(root, file!), line, detail!));
    }
  },

  checkstyle(content, root, { issues }) {
    for (const file of list(object(object(xml.parse(content)).checkstyle).file)) {
      for (const item of list(file.error)) {
        issues.push(issue('Checkstyle', text(item.source).split('.').at(-1) ?? '', fileIn(root, text(file.name)), item.line, text(item.message)));
      }
    }
  },

  spotbugs(content, root, { issues }) {
    for (const bug of list(object(object(xml.parse(content)).BugCollection).BugInstance)) {
      const place = list(bug.SourceLine).at(-1);
      if (!place?.start) continue;
      const file = `${root ? `${root}/` : ''}src/main/java/${text(place.sourcepath)}`;
      issues.push(issue('SpotBugs', text(bug.type), file, place.start, text(bug.type).toLowerCase().replaceAll('_', ' ')));
    }
  },
};

/** `<failure>text</failure>` without attributes is parsed to a plain string. */
function firstFailure(value: unknown): Json | undefined {
  const first: unknown = Array.isArray(value) ? value[0] : value;
  if (first === undefined) return undefined;
  return typeof first === 'string' ? { text: first } : object(first);
}

const issue = (tool: string, rule: string, file: string, line: unknown, detail: string): Issue => ({
  tool,
  rule: rule || null,
  file,
  line: lineOf(line),
  message: cleanOutput(detail).slice(0, 500),
});
