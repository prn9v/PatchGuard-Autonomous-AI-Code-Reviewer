import { posix } from 'node:path';
import { readText, type SourceTree } from '../source-archive';
import { ancestors, filesBelow, isBelow, relativeTo, within } from './paths';
import { type PlanContext, type PlannedStep, POLICY_NOTE, type ProjectPlan, REPORTS } from './plan';

interface PackageJson {
  scripts?: Record<string, string>;
  dependencies?: Record<string, string>;
  devDependencies?: Record<string, string>;
  jest?: unknown;
  eslintConfig?: unknown;
}

const LOCK_FILES = ['package-lock.json', 'npm-shrinkwrap.json'];
const OTHER_LOCK_FILES = ['pnpm-lock.yaml', 'yarn.lock', 'bun.lock', 'bun.lockb'];
const NO_TESTS = /no test specified/;
const LINTABLE = /\.[cm]?[jt]sx?$/;

function readPackage(tree: SourceTree, root: string): PackageJson | null {
  try {
    const parsed: unknown = JSON.parse(readText(tree, within(root, 'package.json')) ?? 'null');
    return typeof parsed === 'object' ? parsed : null;
  } catch {
    return null;
  }
}

const dependenciesOf = (manifest: PackageJson | null) => ({ ...manifest?.dependencies, ...manifest?.devDependencies });
const hasFile = (tree: SourceTree, root: string, pattern: RegExp): boolean =>
  [...tree.keys()].some((path) => (posix.dirname(path) === '.' ? '' : posix.dirname(path)) === root && pattern.test(posix.basename(path)));

/** The test script is a single call of the tool, so arguments after `--` reach that tool. */
const calls = (script: string | undefined, tool: string): boolean =>
  script !== undefined && !/&&|\|\||[;|&]/.test(script) && new RegExp(`(^|[\\s/])${tool}(\\.m?js)?(\\s|$)`).test(script);

type TestTool = 'jest' | 'vitest' | 'npm test';

function testTool(tree: SourceTree, root: string): TestTool | null {
  const manifest = readPackage(tree, root);
  if (!manifest) return null;
  const script = manifest.scripts?.test;
  const dependencies = dependenciesOf(manifest);
  for (const tool of ['jest', 'vitest'] as const) if (calls(script, tool)) return tool;
  // A script of several commands, or one that wraps another tool, is run as the project wrote it.
  if (script && !NO_TESTS.test(script)) return 'npm test';
  if (dependencies.jest || manifest.jest || hasFile(tree, root, /^jest\.config\./)) return 'jest';
  if (dependencies.vitest || hasFile(tree, root, /^vitest\.config\./)) return 'vitest';
  return null;
}

/** The nearest package that has tests, else the nearest package. */
export function findNodeRoot(tree: SourceTree, path: string): string | null {
  const packages = ancestors(path).filter((directory) => tree.has(within(directory, 'package.json')));
  return packages.find((root) => testTool(tree, root) !== null) ?? packages[0] ?? null;
}

export function planNode(tree: SourceTree, root: string, context: PlanContext): ProjectPlan {
  const manifest = readPackage(tree, root);
  const above = [root, ...ancestors(within(root, 'package.json')).filter((directory) => directory !== root)];
  const lockRoot = above.find((directory) => LOCK_FILES.some((name) => tree.has(within(directory, name))));
  const plan: ProjectPlan = {
    ecosystem: 'node',
    root,
    environment: 'Node.js 22',
    notes: [],
    manifests: [],
    generated: [],
    steps: [],
  };

  const dependencies = { ...dependenciesOf(readPackage(tree, lockRoot ?? root)), ...dependenciesOf(manifest) };
  if (Object.keys(dependencies).length > 0) {
    if (!context.mayInstall) {
      plan.notes.push(POLICY_NOTE);
      return plan;
    }
    if (lockRoot === undefined) {
      const other = above.flatMap((directory) => OTHER_LOCK_FILES.filter((name) => tree.has(within(directory, name))))[0];
      plan.notes.push(
        other
          ? `Dependencies were not installed, because ${other} is not supported yet. Only package-lock.json is.`
          : 'Dependencies were not installed, because there is no package-lock.json that pins them.',
      );
      return plan;
    }
    plan.manifests = filesBelow(tree, lockRoot, /(^|\/)(package\.json|package-lock\.json|npm-shrinkwrap\.json)$/);
    plan.steps.push({
      kind: 'install',
      tool: 'npm ci',
      // No install scripts: code from packages does not run while the registry can be reached.
      command: ['npm', 'ci', '--ignore-scripts', '--no-audit', '--no-fund'],
      cwd: lockRoot,
      env: { npm_config_registry: 'https://registry.npmjs.org/' },
    });
  }

  const test = testStep(tree, root, manifest, context);
  if (test) plan.steps.push(test);
  else plan.notes.push('The project has no test script.');
  if (context.analysis) plan.steps.push(...lintSteps(tree, root, manifest, dependencies, context));
  return plan;
}

function testStep(tree: SourceTree, root: string, manifest: PackageJson | null, { testFiles }: PlanContext): PlannedStep | null {
  const tool = testTool(tree, root);
  if (!tool) return null;
  const script = manifest?.scripts?.test;
  const files = testFiles.filter((path) => isBelow(root, path) && LINTABLE.test(path)).map((path) => relativeTo(root, path));
  const through = (name: string, args: string[]) =>
    calls(script, name) ? ['npm', 'test', '--', ...args] : ['npx', '--no', '--', name, ...args];
  const step = { kind: 'test' as const, tool, cwd: root };

  if (tool === 'jest') {
    const path = `${REPORTS}/jest.json`;
    const args = ['--ci', '--coverage=false', '--json', `--outputFile=${path}`, ...(files.length > 0 ? ['--runTestsByPath', ...files] : [])];
    return { ...step, command: through('jest', args), report: { format: 'jest', path } };
  }
  if (tool === 'vitest') {
    const path = `${REPORTS}/vitest.json`;
    const args = ['--run', '--reporter=json', `--outputFile=${path}`, ...files];
    // Vitest writes the same format as Jest.
    return { ...step, command: through('vitest', args), report: { format: 'jest', path } };
  }
  return { ...step, command: ['npm', 'test'] };
}

function lintSteps(
  tree: SourceTree,
  root: string,
  manifest: PackageJson | null,
  dependencies: Record<string, string>,
  { changedFiles }: PlanContext,
): PlannedStep[] {
  const files = changedFiles.filter((path) => isBelow(root, path) && LINTABLE.test(path)).map((path) => relativeTo(root, path));
  const configured = manifest?.eslintConfig !== undefined || hasFile(tree, root, /^(eslint\.config\.[cm]?[jt]s|\.eslintrc(\..+)?)$/);
  if (files.length === 0 || !configured || !dependencies.eslint) return [];
  const path = `${REPORTS}/eslint.json`;
  return [
    {
      kind: 'analysis',
      tool: 'ESLint',
      command: ['npx', '--no', '--', 'eslint', '--format', 'json', '--output-file', path, '--no-error-on-unmatched-pattern', ...files],
      cwd: root,
      report: { format: 'eslint', path },
    },
  ];
}
