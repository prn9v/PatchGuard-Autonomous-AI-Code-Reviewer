import { posix } from 'node:path';
import { readText, type SourceTree, textFile } from '../source-archive';
import { ancestors, filesBelow, isBelow, relativeTo, within } from './paths';
import { DEPS, type PlanContext, type PlannedStep, POLICY_NOTE, type ProjectPlan, SRC } from './plan';

const GRADLE_BUILD = ['build.gradle', 'build.gradle.kts'];
const GRADLE_SETTINGS = ['settings.gradle', 'settings.gradle.kts'];
const CLASS_NAME = /^[A-Za-z_$][\w$]*$/;
/** Seeds for offline work and the resolver script. Part of the image, not of the repository. */
const HELPERS = '/opt/patchguard';

const hasAny = (tree: SourceTree, root: string, names: string[]): boolean => names.some((name) => tree.has(within(root, name)));
const isMaven = (tree: SourceTree, root: string): boolean => tree.has(within(root, 'pom.xml'));

/** The nearest module with a build file. */
export const findJavaRoot = (tree: SourceTree, path: string): string | null =>
  ancestors(path).find((directory) => isMaven(tree, directory) || hasAny(tree, directory, GRADLE_BUILD)) ?? null;

export function planJava(tree: SourceTree, root: string, context: PlanContext): ProjectPlan {
  const maven = isMaven(tree, root);
  const plan: ProjectPlan = {
    ecosystem: 'java',
    root,
    environment: maven ? 'Java 21, Maven' : 'Java 21, Gradle',
    notes: [],
    manifests: [],
    generated: [],
    steps: [],
  };
  // Even an empty project needs plugins, which come from the registry.
  if (!context.mayInstall) {
    plan.notes.push(POLICY_NOTE);
    return plan;
  }
  const classes = context.testFiles
    .filter((path) => isBelow(root, path) && path.endsWith('.java'))
    .map((path) => posix.basename(path, '.java'))
    .filter((name) => CLASS_NAME.test(name));
  return maven ? planMaven(tree, plan, classes, context) : planGradle(tree, plan, classes, context);
}

function planMaven(tree: SourceTree, plan: ProjectPlan, classes: string[], { proxyUrl, analysis }: PlanContext): ProjectPlan {
  const { root } = plan;
  // The parent project builds the modules that this one needs.
  const top = [root, ...ancestors(within(root, 'pom.xml'))].filter((directory) => isMaven(tree, directory)).at(-1) ?? root;
  const module = root === top ? [] : ['-pl', relativeTo(top, root).slice(2), '-am'];
  const repository = [`-Dmaven.repo.local=${DEPS}/m2`, `-Dmaven.repo.local.tail=${HELPERS}/m2`, '-Dmaven.repo.local.tail.ignoreAvailability=true'];
  // The same settings as during installation, because Maven remembers which mirror a file came from.
  const offline = ['mvn', '-B', '-ntp', '-o', '-s', `${DEPS}/settings.xml`, ...repository];

  plan.manifests = filesBelow(tree, top, /(^|\/)pom\.xml$/);
  plan.generated.push(['deps/settings.xml', textFile(mavenSettings(proxyUrl))]);
  plan.steps.push(
    {
      kind: 'install',
      tool: 'Maven dependencies',
      command: [`${HELPERS}/maven-resolve`, '-s', `${DEPS}/settings.xml`, ...repository],
      cwd: top,
    },
    {
      kind: 'test',
      tool: 'Maven',
      command: [
        ...offline, ...module, '-DfailIfNoTests=false', '-Dsurefire.failIfNoSpecifiedTests=false',
        ...(classes.length > 0 ? [`-Dtest=${classes.join(',')}`] : []), 'test',
      ],
      cwd: top,
      report: { format: 'junit', path: `${SRC}/${within(root, 'target/surefire-reports')}` },
    },
  );
  if (!analysis) return plan;
  const poms = [...new Set([top, root])].map((directory) => readText(tree, within(directory, 'pom.xml')) ?? '').join('\n');
  const check = (tool: string, goal: string, format: 'checkstyle' | 'spotbugs', file: string): PlannedStep => ({
    kind: 'analysis',
    tool,
    command: [...offline, ...(module.length > 0 ? module.slice(0, 2) : []), goal],
    cwd: top,
    report: { format, path: `${SRC}/${within(root, `target/${file}`)}` },
  });
  if (poms.includes('maven-checkstyle-plugin')) plan.steps.push(check('Checkstyle', 'checkstyle:check', 'checkstyle', 'checkstyle-result.xml'));
  if (poms.includes('spotbugs-maven-plugin')) plan.steps.push(check('SpotBugs', 'spotbugs:check', 'spotbugs', 'spotbugsXml.xml'));
  return plan;
}

function planGradle(tree: SourceTree, plan: ProjectPlan, classes: string[], { proxyUrl, analysis }: PlanContext): ProjectPlan {
  const { root } = plan;
  const top = [root, ...ancestors(within(root, 'build.gradle'))].find((directory) => hasAny(tree, directory, GRADLE_SETTINGS)) ?? root;
  const project = root === top ? '' : `:${relativeTo(top, root).slice(2).replaceAll('/', ':')}`;
  const env = { GRADLE_USER_HOME: `${DEPS}/gradle` };
  // The Gradle of the image, never the wrapper: the wrapper is a program from the repository.
  const gradle = ['gradle', '--no-daemon', '--console=plain'];
  const proxy = proxyUrl ? new URL(proxyUrl) : null;

  plan.manifests = filesBelow(tree, top, /(^|\/)([^/]+\.gradle(\.kts)?|gradle\.properties|gradle\/[^/]+\.versions\.toml)$/);
  plan.steps.push(
    {
      kind: 'install',
      tool: 'Gradle dependencies',
      command: [
        ...gradle,
        ...(proxy ? ['http', 'https'].flatMap((scheme) => [`-D${scheme}.proxyHost=${proxy.hostname}`, `-D${scheme}.proxyPort=${proxy.port || '80'}`]) : []),
        '-I', `${HELPERS}/resolve.init.gradle`, 'patchguardResolve',
      ],
      cwd: top,
      env,
    },
    {
      kind: 'test',
      tool: 'Gradle',
      command: [...gradle, '--offline', `${project}:test`, ...classes.flatMap((name) => ['--tests', `*${name}`])],
      cwd: top,
      env,
      report: { format: 'junit', path: `${SRC}/${within(root, 'build/test-results/test')}` },
    },
  );
  const build = GRADLE_BUILD.map((name) => readText(tree, within(root, name)) ?? '').join('\n');
  if (analysis && /\bcheckstyle\b/.test(build)) {
    plan.steps.push({
      kind: 'analysis',
      tool: 'Checkstyle',
      command: [...gradle, '--offline', `${project}:checkstyleMain`],
      cwd: top,
      env,
      report: { format: 'checkstyle', path: `${SRC}/${within(root, 'build/reports/checkstyle/main.xml')}` },
    });
  }
  return plan;
}

/** Sends every repository that a project names to Maven Central, through the egress proxy. */
function mavenSettings(proxyUrl: string | null): string {
  const proxy = proxyUrl ? new URL(proxyUrl) : null;
  const proxies = proxy
    ? `<proxies><proxy><id>egress</id><active>true</active><protocol>http</protocol><host>${proxy.hostname}</host><port>${proxy.port || '80'}</port></proxy></proxies>`
    : '';
  return `<settings>${proxies}<mirrors><mirror><id>central-only</id><mirrorOf>*</mirrorOf><url>https://repo.maven.apache.org/maven2</url></mirror></mirrors></settings>\n`;
}
