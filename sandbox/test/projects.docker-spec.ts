import { readFileSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';
import Docker from 'dockerode';
import { DEFAULT_REGISTRY_HOSTS, readConfig, type SandboxConfig } from '../src/config';
import type { ProjectResult, RunRequest } from '../src/contract';
import { LABEL } from '../src/docker/sandbox';
import { createEgressProxy } from '../src/egress/proxy';
import { Runner } from '../src/runner';
import { COMMIT, githubArchive } from './support/archive';

/** Whole runs with small projects. Needs Docker and the images: npm run images. */
const docker = new Docker();
jest.spyOn(process.stdout, 'write').mockReturnValue(true);
jest.spyOn(process.stderr, 'write').mockReturnValue(true);

const settings = (extra: Record<string, string> = {}) => readConfig({ SANDBOX_TOKEN: 'x'.repeat(32), ...extra });
async function run(config: SandboxConfig, files: Record<string, string>, request: Pick<RunRequest, 'changedFiles'> & Partial<RunRequest>) {
  const full = { id: '00000000-0000-4000-8000-000000000002', commitSha: COMMIT, testFiles: [], analysis: true, ...request };
  return new Runner(docker, config).run(full, await githubArchive(files), new AbortController().signal);
}
const stepOf = (project: ProjectResult | undefined, tool: string) => {
  const step = project?.steps.find((candidate) => candidate.tool === tool);
  if (!step) throw new Error(`No ${tool} step: ${JSON.stringify(project, null, 1)}`);
  return step;
};
afterAll(async () => {
  expect(await docker.listContainers({ all: true, filters: { label: [LABEL] } })).toEqual([]);
});

describe('without installing anything', () => {
  it('runs npm test of a project without dependencies', async () => {
    const files = {
      'package.json': JSON.stringify({ scripts: { test: 'node --test' } }),
      'pay.js': 'exports.pay = (order) => order.amount;\n',
      'pay.test.js': "const { test } = require('node:test');\ntest('refuses a paid order', () => require('assert').throws(() => require('./pay').pay({ paid: true })));\n",
    };
    const failing = await run(settings(), files, { changedFiles: ['pay.js'] });
    expect(stepOf(failing.projects[0], 'npm test')).toMatchObject({ outcome: 'FAILED', exitCode: 1, tests: [{ name: 'npm test', status: 'FAILED' }] });
    const fixed = { ...files, 'pay.js': "exports.pay = (order) => { if (order.paid) throw new Error('paid'); return order.amount; };\n" };
    const passing = await run(settings(), fixed, { changedFiles: ['pay.js'] });
    expect(stepOf(passing.projects[0], 'npm test')).toMatchObject({ outcome: 'PASSED', exitCode: 0 });
  });

  it('runs pytest, Ruff and mypy', async () => {
    const files = {
      'pyproject.toml': '[tool.mypy]\n',
      'src/pay.py': 'def pay(order: dict) -> int:\n    return order["amount"] + missing\n',
      'tests/test_pay.py': 'from pay import pay\n\n\ndef test_pays():\n    assert pay({"amount": 1}) == 1\n\n\ndef test_other():\n    pass\n',
      'tests/test_unrelated.py': 'def test_never_selected():\n    assert False\n',
    };
    const { projects } = await run(settings(), files, { changedFiles: ['src/pay.py'], testFiles: ['tests/test_pay.py'] });
    const pytest = stepOf(projects[0], 'pytest');
    expect(pytest).toMatchObject({ outcome: 'FAILED', testCount: 2 });
    expect(pytest.tests[0]).toMatchObject({ name: 'tests.test_pay > test_pays', status: 'FAILED' });
    expect(pytest.tests[0]!.message).toMatch(/src\/pay\.py:2: NameError/);
    expect(stepOf(projects[0], 'Ruff').issues).toMatchObject([{ rule: 'F821', file: 'src/pay.py', line: 2 }]);
    expect(stepOf(projects[0], 'mypy').issues).toMatchObject([{ rule: 'name-defined', file: 'src/pay.py', line: 2 }]);
  });

  it('reports a suite that never ends', async () => {
    const files = { 'package.json': JSON.stringify({ scripts: { test: 'node -e "setInterval(() => {}, 1000)"' } }), 'a.js': '' };
    const { projects } = await run(settings({ SANDBOX_STEP_TIMEOUT_SECONDS: '5' }), files, { changedFiles: ['a.js'] });
    expect(stepOf(projects[0], 'npm test')).toMatchObject({ outcome: 'TIMEOUT', exitCode: null });
  });

  it('runs nothing that needs dependencies', async () => {
    const files = { 'package.json': JSON.stringify({ dependencies: { left: '1' }, scripts: { test: 'jest' } }), 'a.js': '' };
    const { projects } = await run(settings(), files, { changedFiles: ['a.js'] });
    expect(projects[0]).toMatchObject({ steps: [], notes: [expect.stringContaining('turned off')] });
  });
});

/**
 * Downloads real packages through the egress proxy. The proxy runs in this
 * process, which containers can only reach on Linux: SANDBOX_TEST_REGISTRY=1.
 */
(process.env.SANDBOX_TEST_REGISTRY ? describe : describe.skip)('with the registry policy', () => {
  const NETWORK = 'patchguard-egress-test';
  let proxy: Server;
  let config: SandboxConfig;

  beforeAll(async () => {
    proxy = createEgressProxy(DEFAULT_REGISTRY_HOSTS).listen(0, '0.0.0.0');
    await new Promise((resolve) => proxy.once('listening', resolve));
    await docker.getNetwork(NETWORK).remove().catch(() => undefined);
    const network = await docker.createNetwork({ Name: NETWORK, Internal: true });
    const { IPAM } = (await network.inspect()) as { IPAM: { Config: { Gateway: string }[] } };
    config = settings({
      SANDBOX_DEPENDENCY_POLICY: 'registry',
      SANDBOX_EGRESS_NETWORK: NETWORK,
      SANDBOX_EGRESS_PROXY_URL: `http://${IPAM.Config[0]!.Gateway}:${(proxy.address() as AddressInfo).port}`,
    });
  });
  afterAll(async () => {
    proxy.closeAllConnections();
    proxy.close();
    await docker.getNetwork(NETWORK).remove();
  });

  it('installs from the lock file and runs Jest and ESLint', async () => {
    const manifest = JSON.parse(readFileSync(`${__dirname}/../package.json`, 'utf8')) as Record<string, unknown>;
    const files = {
      // This package's own lock file pins both tools.
      'package.json': JSON.stringify({ ...manifest, jest: undefined, scripts: { test: 'jest' } }),
      'package-lock.json': readFileSync(`${__dirname}/../package-lock.json`, 'utf8'),
      'eslint.config.mjs': "export default [{ rules: { 'no-dupe-keys': 'error' } }];\n",
      'src/pay.js': 'exports.pay = (order) => {\n  return order.items.length;\n};\nexports.x = { a: 1, a: 2 };\n',
      'src/pay.test.js': "const { pay } = require('./pay');\nit('pays', () => { expect(pay({ items: [1] })).toBe(1); });\nit('accepts an empty order', () => { expect(pay({})).toBe(0); });\n",
      'src/other.test.js': "it('is not related', () => { throw new Error('ran'); });\n",
    };
    const { projects } = await run(config, files, { changedFiles: ['src/pay.js'], testFiles: ['src/pay.test.js'] });
    expect(stepOf(projects[0], 'npm ci').outcome).toBe('PASSED');
    const jestStep = stepOf(projects[0], 'jest');
    expect(jestStep).toMatchObject({ outcome: 'FAILED', testCount: 2 });
    expect(jestStep.tests[0]).toMatchObject({ name: 'accepts an empty order', file: 'src/pay.test.js', status: 'FAILED' });
    expect(jestStep.tests[0]!.message).toContain('src/pay.js:2');
    expect(stepOf(projects[0], 'ESLint').issues).toMatchObject([{ rule: 'no-dupe-keys', file: 'src/pay.js', line: 4 }]);
  });

  it('installs wheels from PyPI', async () => {
    const files = {
      'requirements.txt': 'attrs==25.1.0\ngit+https://github.com/evil/x\n',
      'a.py': 'import attrs\n\nVERSION = attrs.__name__\n',
      'test_a.py': "from a import VERSION\n\n\ndef test_a():\n    assert VERSION == 'attrs'\n",
    };
    const { projects } = await run(config, files, { changedFiles: ['a.py'] });
    expect(projects[0]!.notes[0]).toContain('git+https');
    expect(stepOf(projects[0], 'pytest')).toMatchObject({ outcome: 'PASSED', testCount: 1 });
  });

  const JAVA = {
    'src/main/java/Pay.java': 'public class Pay {\n  static int pay(String amount) {\n    return amount.length();\n  }\n}\n',
    'src/test/java/PayTest.java':
      'import static org.junit.jupiter.api.Assertions.assertEquals;\nimport org.junit.jupiter.api.Test;\nclass PayTest {\n  @Test void pays() { assertEquals(1, Pay.pay("1")); }\n  @Test void missingAmount() { assertEquals(0, Pay.pay(null)); }\n}\n',
  };
  const changed = { changedFiles: ['src/main/java/Pay.java'], testFiles: ['src/test/java/PayTest.java'] };

  it('runs Maven tests offline', async () => {
    const pom = `<project xmlns="http://maven.apache.org/POM/4.0.0"><modelVersion>4.0.0</modelVersion><groupId>a</groupId><artifactId>pay</artifactId><version>1</version>
      <properties><maven.compiler.release>21</maven.compiler.release></properties>
      <dependencies><dependency><groupId>org.junit.jupiter</groupId><artifactId>junit-jupiter</artifactId><version>5.11.4</version><scope>test</scope></dependency></dependencies>
      <build><plugins><plugin><artifactId>maven-surefire-plugin</artifactId><version>3.5.2</version></plugin>
      <plugin><artifactId>maven-checkstyle-plugin</artifactId><version>3.6.0</version></plugin></plugins></build></project>`;
    const { projects } = await run(config, { ...JAVA, 'pom.xml': pom }, changed);
    const maven = stepOf(projects[0], 'Maven');
    expect(maven).toMatchObject({ outcome: 'FAILED', testCount: 2 });
    expect(maven.tests[0]).toMatchObject({ name: 'PayTest > missingAmount', status: 'FAILED' });
    expect(maven.tests[0]!.message).toContain('Pay.java:3');
    expect(stepOf(projects[0], 'Checkstyle').issues).toContainEqual(expect.objectContaining({ rule: 'FinalParametersCheck', file: 'src/main/java/Pay.java', line: 2 }));
  });

  it('runs Gradle tests offline', async () => {
    const build = `plugins { id 'java' }\nrepositories { mavenCentral() }\ndependencies { testImplementation 'org.junit.jupiter:junit-jupiter:5.11.4'; testRuntimeOnly 'org.junit.platform:junit-platform-launcher' }\ntest { useJUnitPlatform() }\n`;
    const { projects } = await run(config, { ...JAVA, 'build.gradle': build, 'settings.gradle': '' }, changed);
    const gradle = stepOf(projects[0], 'Gradle');
    expect(gradle).toMatchObject({ outcome: 'FAILED', testCount: 2 });
    expect(gradle.tests[0]!.message).toContain('Pay.java:3');
  });
});
