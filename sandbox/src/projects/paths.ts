import { posix } from 'node:path';
import type { SourceTree } from '../source-archive';

/** Names that no tool can mistake for an option, a pattern or a second argument. */
const SAFE_PATH = /^[\w@.+()[\]$ -]+(\/[\w@.+()[\]$ -]+)*$/;

export const isSafePath = (path: string): boolean => SAFE_PATH.test(path) && !path.split('/').some((part) => part === '..' || part === '.');

export const isBelow = (root: string, path: string): boolean => root === '' || path.startsWith(`${root}/`);

/** With `./` in front, so that a file called `--help` stays a file. */
export const relativeTo = (root: string, path: string): string => `./${root === '' ? path : path.slice(root.length + 1)}`;

/** The directory of a file and all directories above it, nearest first. The top level is ''. */
export function ancestors(path: string): string[] {
  const result: string[] = [];
  for (let directory = posix.dirname(path); directory !== '.'; directory = posix.dirname(directory)) result.push(directory);
  return [...result, ''];
}

export const within = (root: string, name: string): string => (root === '' ? name : `${root}/${name}`);

const SKIPPED = /(^|\/)(node_modules|vendor|dist|build|target|\.venv)\//;

/** Paths of the source tree below a directory that match, without third-party and build output. */
export const filesBelow = (tree: SourceTree, root: string, pattern: RegExp): string[] =>
  [...tree.keys()].filter((path) => isBelow(root, path) && pattern.test(path) && !SKIPPED.test(path));
