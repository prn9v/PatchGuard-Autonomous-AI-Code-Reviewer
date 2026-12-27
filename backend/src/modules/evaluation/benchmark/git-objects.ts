import { createHash } from 'node:crypto';

/** One moment for every fixture, so that the same files always give the same commit id. */
const PERSON = 'PatchGuard Benchmark <benchmark@patchguard.invalid> 1767225600 +0000';

type Tree = Map<string, string | Tree>;

function hash(type: 'blob' | 'tree' | 'commit', content: Buffer): string {
  return createHash('sha1').update(`${type} ${content.length}\0`).update(content).digest('hex');
}

function treeId(tree: Tree): string {
  const entries = [...tree]
    .map(([name, value]) => {
      const isFile = typeof value === 'string';
      return {
        // Git sorts folders as if their name ended with a slash.
        key: Buffer.from(isFile ? name : `${name}/`),
        content: Buffer.concat([
          Buffer.from(`${isFile ? '100644' : '40000'} ${name}\0`),
          Buffer.from(isFile ? hash('blob', Buffer.from(value)) : treeId(value), 'hex'),
        ]),
      };
    })
    .sort((a, b) => Buffer.compare(a.key, b.key));
  return hash('tree', Buffer.concat(entries.map(({ content }) => content)));
}

/**
 * The id that git gives to a commit with these files. It lets anyone rebuild
 * a fixture as a real repository and compare the result.
 */
export function commitId(files: ReadonlyMap<string, string>, message: string, parent?: string): string {
  const root: Tree = new Map();
  for (const [path, text] of files) {
    const parts = path.split('/');
    let folder = root;
    for (const part of parts.slice(0, -1)) {
      const next = folder.get(part);
      const child: Tree = typeof next === 'object' ? next : new Map<string, string | Tree>();
      folder.set(part, child);
      folder = child;
    }
    folder.set(parts.at(-1)!, text);
  }
  const lines = [`tree ${treeId(root)}`, ...(parent ? [`parent ${parent}`] : []), `author ${PERSON}`, `committer ${PERSON}`, '', message, ''];
  return hash('commit', Buffer.from(lines.join('\n')));
}
