import type { SourceTree } from '../source-archive';
import { textFile } from '../source-archive';
import { planProjects } from './detect';
import type { ProjectPlan } from './plan';
import { requirements } from './python';

const treeOf = (files: Record<string, string>): SourceTree => new Map(Object.entries(files).map(([path, text]) => [path, textFile(text)]));

function plan(files: Record<string, string>, changedFiles: string[], testFiles: string[] = [], mayInstall = true) {
  return planProjects(treeOf(files), { changedFiles, testFiles, analysis: true }, { mayInstall, proxyUrl: mayInstall ? 'http://egress:4101' : null });
}
const commands = ({ steps }: ProjectPlan) => steps.map(({ command }) => command.join(' '));
const json = JSON.stringify;

describe('JavaScript and TypeScript', () => {
  const locked = { 'package-lock.json': '{}', 'src/a.ts': '', 'src/a.test.ts': '' };

  it('runs Jest through the test script with the related tests', () => {
    const { plans } = plan(
      { ...locked, 'package.json': json({ scripts: { test: 'jest --selectProjects unit' }, devDependencies: { jest: '30', eslint: '9' } }), 'eslint.config.mjs': '' },
      ['src/a.ts'],
      ['src/a.test.ts', 'src/gone.test.ts'],
    );
    expect(plans).toHaveLength(1);
    expect(commands(plans[0]!)).toEqual([
      'npm ci --ignore-scripts --no-audit --no-fund',
      'npm test -- --ci --coverage=false --json --outputFile=/work/reports/jest.json --runTestsByPath ./src/a.test.ts',
      'npx --no -- eslint --format json --output-file /work/reports/eslint.json --no-error-on-unmatched-pattern ./src/a.ts',
    ]);
    // Installation sees the manifests and nothing else.
    expect(plans[0]!.manifests).toEqual(['package-lock.json', 'package.json']);
  });

  it('runs other scripts as they are, and Jest directly when there is no script', () => {
    const scripts = plan({ 'package.json': json({ scripts: { test: 'tsc && jest' } }), 'a.js': '' }, ['a.js']);
    expect(commands(scripts.plans[0]!)).toEqual(['npm test']);
    const direct = plan({ ...locked, 'package.json': json({ devDependencies: { jest: '30' } }) }, ['src/a.ts']);
    expect(commands(direct.plans[0]!)[1]).toMatch(/^npx --no -- jest --ci/);
    const vitest = plan({ ...locked, 'package.json': json({ scripts: { test: 'vitest' }, devDependencies: { vitest: '5' } }) }, ['src/a.ts']);
    expect(commands(vitest.plans[0]!)[1]).toBe('npm test -- --run --reporter=json --outputFile=/work/reports/vitest.json');
  });

  it('finds the project of each file in a repository with several', () => {
    const { plans } = plan(
      {
        'package.json': json({ name: 'root' }),
        'backend/package.json': json({ scripts: { test: 'node --test' } }),
        'backend/src/a.js': '',
        'worker/requirements.txt': '',
        'worker/main.py': '',
        'worker/test_main.py': '',
      },
      ['backend/src/a.js', 'worker/main.py'],
    );
    expect(plans.map(({ ecosystem, root }) => [ecosystem, root])).toEqual([
      ['node', 'backend'],
      ['python', 'worker'],
    ]);
  });

  it('installs nothing when the policy forbids it or nothing pins the versions', () => {
    const files = { ...locked, 'package.json': json({ scripts: { test: 'jest' }, devDependencies: { jest: '30' } }) };
    const forbidden = plan(files, ['src/a.ts'], [], false).plans[0]!;
    expect(forbidden.steps).toEqual([]);
    expect(forbidden.notes[0]).toContain('turned off');
    const unpinned = plan({ 'package.json': files['package.json'], 'yarn.lock': '', 'src/a.ts': '' }, ['src/a.ts']).plans[0]!;
    expect(unpinned.steps).toEqual([]);
    expect(unpinned.notes[0]).toContain('yarn.lock is not supported');
  });
});

describe('Python', () => {
  it('runs pytest, Ruff, and mypy only where it is configured', () => {
    const files = { 'requirements.txt': 'flask==3.1.0\n', 'app.py': '', 'tests/test_app.py': '' };
    const [project] = plan(files, ['app.py'], ['tests/test_app.py']).plans;
    expect(project!.steps.map(({ tool }) => tool)).toEqual(['pip install', 'pytest', 'Ruff']);
    expect(commands(project!)[0]).toContain('--only-binary=:all:');
    expect(commands(project!)[1]).toMatch(/--junitxml=\/work\/reports\/pytest.xml \.\/tests\/test_app.py$/);
    expect(commands(project!)[2]).toContain('--isolated --select E9,F ./app.py');
    const typed = plan({ ...files, 'pyproject.toml': '[tool.mypy]\nstrict = true\n[tool.ruff]\n' }, ['app.py']).plans[0]!;
    expect(typed.steps.map(({ tool }) => tool)).toContain('mypy');
    expect(commands(typed)[2]).not.toContain('--isolated');
  });

  it('accepts only packages by name', () => {
    const tree = treeOf({
      'requirements.txt': [
        'flask>=3,<4  # web',
        'uvicorn[standard]==0.30.0 ; python_version > "3.8"',
        '-r other.txt',
        'attrs==25.1.0 --hash=sha256:abc \\',
        '    --hash=sha256:def',
        '--index-url https://evil.example',
        'git+https://github.com/evil/x',
        'evil @ https://evil.example/x.whl',
        './local',
        '-e .',
        'x==${TOKEN}',
      ].join('\n'),
      'pyproject.toml': '[project]\ndependencies = ["httpx"]\n[project.optional-dependencies]\ntest = ["pytest-asyncio"]\n',
    });
    const { accepted, refused } = requirements(tree, '');
    expect(accepted).toEqual(['flask>=3,<4', 'uvicorn[standard]==0.30.0 ; python_version > "3.8"', 'attrs==25.1.0', 'httpx', 'pytest-asyncio']);
    expect(refused).toEqual(['--index-url https://evil.example', 'git+https://github.com/evil/x', 'evil @ https://evil.example/x.whl', './local', '-e .', 'x==${TOKEN}']);
  });
});

describe('Java', () => {
  it('builds a Maven module with its parent, offline, and runs Checkstyle where it is configured', () => {
    const [project] = plan(
      { 'pom.xml': '<artifactId>maven-checkstyle-plugin</artifactId>', 'core/pom.xml': '', 'core/src/main/java/A.java': '', 'core/src/test/java/ATest.java': '' },
      ['core/src/main/java/A.java'],
      ['core/src/test/java/ATest.java'],
    ).plans;
    expect(project!.steps.map(({ tool }) => tool)).toEqual(['Maven dependencies', 'Maven', 'Checkstyle']);
    expect(commands(project!)[1]).toMatch(/^mvn -B -ntp -o .* -pl core -am .*-Dtest=ATest test$/);
    expect(project!.manifests).toEqual(['pom.xml', 'core/pom.xml']);
  });

  it('uses the Gradle of the image, never the wrapper', () => {
    const [project] = plan(
      { 'settings.gradle': '', gradlew: '', 'app/build.gradle': '', 'app/src/main/java/A.java': '', 'app/src/test/java/ATest.java': '' },
      ['app/src/main/java/A.java'],
      ['app/src/test/java/ATest.java'],
    ).plans;
    expect(commands(project!)[1]).toBe('gradle --no-daemon --console=plain --offline :app:test --tests *ATest');
    expect(project!.manifests).toEqual(['settings.gradle', 'app/build.gradle']);
  });
});

it('ignores file names that a tool could take for something else', () => {
  const files = { 'package.json': json({ scripts: { test: 'jest' } }), '--config=evil.js': '', 'a;rm -rf.test.js': '', 'ok.test.js': '' };
  const { plans } = plan(files, ['--config=evil.js'], ['--config=evil.js', 'a;rm -rf.test.js', '../x.test.js', 'ok.test.js']);
  expect(plans[0]!.steps[0]!.command.slice(-2)).toEqual(['--runTestsByPath', './ok.test.js']);
});

it('explains when no project is supported', () => {
  expect(plan({ 'main.go': '' }, ['main.go'])).toMatchObject({ plans: [], notes: [expect.stringContaining('No supported project')] });
});
