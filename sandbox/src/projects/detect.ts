import type { Ecosystem, RunRequest } from '../contract';
import type { SourceTree } from '../source-archive';
import { findJavaRoot, planJava } from './java';
import { findNodeRoot, planNode } from './node';
import { isSafePath } from './paths';
import type { PlanContext, ProjectPlan } from './plan';
import { findPythonRoot, planPython } from './python';

/** One pull request rarely touches more, and each project costs minutes. */
const MAX_PROJECTS = 3;

const PROFILES: Record<
  Ecosystem,
  {
    files: RegExp;
    findRoot: (tree: SourceTree, path: string) => string | null;
    plan: (tree: SourceTree, root: string, context: PlanContext) => ProjectPlan;
  }
> = {
  node: { files: /\.([cm]?[jt]sx?|vue|svelte)$|(^|\/)package(-lock)?\.json$/, findRoot: findNodeRoot, plan: planNode },
  python: { files: /\.pyi?$|(^|\/)(pyproject\.toml|[\w-]*requirements[\w-]*\.txt)$/, findRoot: findPythonRoot, plan: planPython },
  java: { files: /\.java$|(^|\/)(pom\.xml|build\.gradle(\.kts)?)$/, findRoot: findJavaRoot, plan: planJava },
};

/** Finds the projects that a change belongs to, from their configuration files, and plans what to run. */
export function planProjects(
  tree: SourceTree,
  request: Pick<RunRequest, 'changedFiles' | 'testFiles' | 'analysis'>,
  policy: Pick<PlanContext, 'mayInstall' | 'proxyUrl'>,
): { plans: ProjectPlan[]; notes: string[] } {
  // Deleted files still say which project changed, but tools can only open files that exist.
  const existing = (paths: string[]) => paths.filter((path) => isSafePath(path) && tree.has(path));
  const context: PlanContext = {
    ...policy,
    changedFiles: existing(request.changedFiles),
    testFiles: existing(request.testFiles),
    analysis: request.analysis,
  };
  const found = new Map<string, { ecosystem: Ecosystem; root: string; files: number }>();
  for (const path of request.changedFiles) {
    for (const ecosystem of Object.keys(PROFILES) as Ecosystem[]) {
      if (!PROFILES[ecosystem].files.test(path)) continue;
      const root = PROFILES[ecosystem].findRoot(tree, path);
      if (root === null || (root !== '' && !isSafePath(root))) continue;
      const key = `${ecosystem}:${root}`;
      const project = found.get(key) ?? { ecosystem, root, files: 0 };
      found.set(key, { ...project, files: project.files + 1 });
    }
  }
  const ranked = [...found.values()].sort((a, b) => b.files - a.files || a.root.localeCompare(b.root));
  const notes: string[] = [];
  if (ranked.length === 0) {
    notes.push('No supported project was found around the changed files. JavaScript, TypeScript, Python and Java projects are supported.');
  }
  if (ranked.length > MAX_PROJECTS) {
    notes.push(`Only the ${MAX_PROJECTS} projects with the most changed files were run, out of ${ranked.length}.`);
  }
  return { plans: ranked.slice(0, MAX_PROJECTS).map(({ ecosystem, root }) => PROFILES[ecosystem].plan(tree, root, context)), notes };
}
