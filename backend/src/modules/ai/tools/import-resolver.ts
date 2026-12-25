import { posix } from 'node:path';
import { isJavaScriptFamily, type Language } from './languages';

const JS_SUFFIXES = ['', '.ts', '.tsx', '.js', '.jsx', '.mts', '.cts', '.mjs', '.cjs', '/index.ts', '/index.tsx', '/index.js', '/index.jsx'];

/**
 * Finds the repository file behind an import. Returns null for packages.
 * Path aliases such as `@/lib/db` are matched by their ending, because the
 * alias itself is defined in a build configuration.
 */
export function resolveImport(
  source: string,
  fromPath: string,
  language: Language,
  paths: ReadonlySet<string>,
): string | null {
  if (isJavaScriptFamily(language)) return resolveJavaScript(source, fromPath, paths);
  if (language === 'python') return resolvePython(source, fromPath, paths);
  return nearest(paths, `${source.replace(/\./g, '/')}.java`, fromPath);
}

function resolveJavaScript(source: string, fromPath: string, paths: ReadonlySet<string>): string | null {
  // TypeScript sources import './a.js' and mean './a.ts'.
  const bases = [source, source.replace(/\.[cm]?jsx?$/, '')];
  if (source.startsWith('.')) {
    for (const base of bases) {
      const target = posix.normalize(posix.join(posix.dirname(fromPath), base)).replace(/\/$/, '');
      const match = JS_SUFFIXES.map((suffix) => target + suffix).find((path) => paths.has(path));
      if (match) return match;
    }
    return null;
  }
  const alias = /^(?:@\/|~\/|#|\$lib\/|src\/|app\/)(.+)$/.exec(source)?.[1];
  if (!alias) return null;
  for (const suffix of JS_SUFFIXES.slice(1)) {
    const match = nearest(paths, alias + suffix, fromPath);
    if (match) return match;
  }
  return null;
}

function resolvePython(source: string, fromPath: string, paths: ReadonlySet<string>): string | null {
  const dots = /^\.*/.exec(source)![0].length;
  const relative = source.slice(dots).replace(/\./g, '/');
  if (dots > 0) {
    let directory = posix.dirname(fromPath);
    for (let level = 1; level < dots; level += 1) directory = posix.dirname(directory);
    const target = posix.normalize(posix.join(directory, relative));
    return [`${target}.py`, `${target}/__init__.py`].find((path) => paths.has(path)) ?? null;
  }
  return nearest(paths, `${relative}.py`, fromPath) ?? nearest(paths, `${relative}/__init__.py`, fromPath);
}

/** The file with this ending that shares the most directories with the importing file. */
function nearest(paths: ReadonlySet<string>, ending: string, fromPath: string): string | null {
  if (paths.has(ending)) return ending;
  let best: string | null = null;
  let bestScore = -1;
  for (const path of paths) {
    if (!path.endsWith(`/${ending}`)) continue;
    const score = sharedDirectories(path, fromPath);
    if (score > bestScore) [best, bestScore] = [path, score];
  }
  return best;
}

export function sharedDirectories(a: string, b: string): number {
  const [left, right] = [a.split('/'), b.split('/')];
  let count = 0;
  while (count < left.length - 1 && count < right.length - 1 && left[count] === right[count]) count += 1;
  return count;
}
