import { readText, type SourceTree, textFile } from '../source-archive';
import { ancestors, filesBelow, isBelow, relativeTo, within } from './paths';
import { DEPS, type PlanContext, type PlannedStep, POLICY_NOTE, type ProjectPlan, REPORTS, SRC } from './plan';

// The package has a CommonJS build, but its type declarations only describe the ESM one.
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { parse } = require('smol-toml') as { parse: (text: string) => Record<string, unknown> };

const PROJECT_FILES = ['pyproject.toml', 'requirements.txt', 'setup.py', 'setup.cfg', 'pytest.ini', 'tox.ini'];
const REQUIREMENT_FILES = [
  'requirements.txt',
  'requirements-dev.txt',
  'requirements-test.txt',
  'requirements_dev.txt',
  'requirements_test.txt',
  'dev-requirements.txt',
  'test-requirements.txt',
];
const TEST_GROUPS = ['test', 'tests', 'testing', 'dev'];
/** A package name with extras, versions and markers. No addresses, paths, options or variables. */
const REQUIREMENT = /^[A-Za-z0-9][\w.-]*\s*(\[[\w.,\s-]*\])?\s*(\(?\s*[<>=!~][\w.*+!<>=~,\s]*\)?)?\s*(;[\w\s.'"<>=!~()+-]*)?$/;
const TEST_FILE = /(^|\/)(test_[^/]+|[^/]+_test)\.py$/;

export const findPythonRoot = (tree: SourceTree, path: string): string | null =>
  ancestors(path).find((directory) => PROJECT_FILES.some((name) => tree.has(within(directory, name)))) ?? null;

export function planPython(tree: SourceTree, root: string, context: PlanContext): ProjectPlan {
  const plan: ProjectPlan = {
    ecosystem: 'python',
    root,
    environment: 'Python 3.13',
    notes: [],
    manifests: [],
    generated: [],
    steps: [],
  };
  const { accepted, refused } = requirements(tree, root);
  if (refused.length > 0) {
    plan.notes.push(`Not installed, because only packages from PyPI are allowed: ${refused.slice(0, 5).join(', ').slice(0, 300)}`);
  }
  if (accepted.length > 0) {
    if (context.mayInstall) {
      plan.generated.push(['deps/requirements.txt', textFile(`${accepted.join('\n')}\n`)]);
      plan.steps.push({
        kind: 'install',
        tool: 'pip install',
        // Wheels only: building a source package would run its code while the registry can be reached.
        command: [
          'python', '-m', 'pip', 'install', '--no-input', '--disable-pip-version-check', '--only-binary=:all:',
          '--target', `${DEPS}/python`, '-r', `${DEPS}/requirements.txt`,
        ],
        cwd: '',
        env: { PIP_INDEX_URL: 'https://pypi.org/simple', PIP_CONFIG_FILE: '/dev/null', PIP_NO_CACHE_DIR: '1' },
      });
    } else plan.notes.push(POLICY_NOTE);
  }

  const env = {
    PYTHONPATH: [`${DEPS}/python`, `${SRC}/${root}`, `${SRC}/${within(root, 'src')}`].join(':'),
    PYTHONDONTWRITEBYTECODE: '1',
  };
  const python = (paths: string[]) =>
    paths.filter((path) => isBelow(root, path) && path.endsWith('.py')).map((path) => relativeTo(root, path));
  if (filesBelow(tree, root, TEST_FILE).length > 0) {
    const path = `${REPORTS}/pytest.xml`;
    plan.steps.push({
      kind: 'test',
      tool: 'pytest',
      command: ['python', '-m', 'pytest', '-q', '-p', 'no:cacheprovider', `--junitxml=${path}`, ...python(context.testFiles)],
      cwd: root,
      env,
      report: { format: 'junit', path },
    });
  } else plan.notes.push('The project has no pytest tests.');

  const changed = python(context.changedFiles);
  if (context.analysis && changed.length > 0) plan.steps.push(...analysis(tree, root, changed, env));
  return plan;
}

function analysis(tree: SourceTree, root: string, files: string[], env: Record<string, string>): PlannedStep[] {
  const pyproject = readText(tree, within(root, 'pyproject.toml')) ?? '';
  const ruffConfigured =
    /^\[tool\.ruff/m.test(pyproject) || tree.has(within(root, 'ruff.toml')) || tree.has(within(root, '.ruff.toml'));
  const path = `${REPORTS}/ruff.json`;
  const steps: PlannedStep[] = [
    {
      kind: 'analysis',
      tool: 'Ruff',
      command: [
        'ruff', 'check', '--no-cache', '--output-format', 'json', '--output-file', path,
        // Without a configuration only rules about real errors, not about style.
        ...(ruffConfigured ? [] : ['--isolated', '--select', 'E9,F']),
        ...files,
      ],
      cwd: root,
      report: { format: 'ruff', path },
    },
  ];
  const mypyConfigured =
    /^\[tool\.mypy/m.test(pyproject) ||
    tree.has(within(root, 'mypy.ini')) ||
    tree.has(within(root, '.mypy.ini')) ||
    /^\[mypy\]/m.test(readText(tree, within(root, 'setup.cfg')) ?? '');
  if (mypyConfigured) {
    steps.push({
      kind: 'analysis',
      tool: 'mypy',
      command: ['python', '-m', 'mypy', '--no-error-summary', '--show-error-codes', '--no-pretty', '--no-color-output', '--cache-dir', '/tmp/mypy', ...files],
      cwd: root,
      env,
      report: { format: 'mypy', path: 'stdout' },
    });
  }
  return steps;
}

/** What the project asks for, split into packages that may be installed and everything else. */
export function requirements(tree: SourceTree, root: string): { accepted: string[]; refused: string[] } {
  const lines = REQUIREMENT_FILES.flatMap((name) => (readText(tree, within(root, name)) ?? '').split('\n'))
    .map((line) => line.replace(/(^|\s)#.*$/, '').trim())
    // These only include other files, and the usual ones are already read.
    .filter((line) => line !== '' && !/^(-r|--requirement|-c|--constraint)\b/.test(line))
    .map((line) => line.replace(/\s+--hash=.*$/, '').replace(/\s*\\$/, ''))
    .filter((line) => !/^--hash=/.test(line));
  const all = [...new Set([...lines, ...fromPyproject(readText(tree, within(root, 'pyproject.toml')))])];
  return { accepted: all.filter((line) => REQUIREMENT.test(line)), refused: all.filter((line) => !REQUIREMENT.test(line)) };
}

function fromPyproject(text: string | null): string[] {
  let content: Record<string, unknown>;
  try {
    content = parse(text ?? '');
  } catch {
    return [];
  }
  const table = (value: unknown) => (typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : {});
  const strings = (value: unknown) => (Array.isArray(value) ? value.filter((item) => typeof item === 'string') : []);
  const project = table(content.project);
  const optional = table(project['optional-dependencies']);
  const groups = table(content['dependency-groups']);
  return [strings(project.dependencies), ...TEST_GROUPS.flatMap((name) => [strings(optional[name]), strings(groups[name])])].flat();
}
