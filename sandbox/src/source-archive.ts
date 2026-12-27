import { posix } from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { promisify } from 'node:util';
import { gunzip } from 'node:zlib';
import tar from 'tar-stream';
import { SourceError } from './errors';

const unzip = promisify(gunzip);

/** The user inside every sandbox container. It exists on no host. */
export const SANDBOX_UID = 10_001;
const MAX_ENTRIES = 50_000;

export type SourceEntry = { mode: number } & ({ type: 'file'; data: Buffer } | { type: 'symlink'; target: string });
/** Paths relative to the repository. */
export type SourceTree = Map<string, SourceEntry>;

/**
 * Reads the archive that GitHub makes of one commit. It is parsed here, in
 * memory, and only plain files and links inside the repository are kept, so
 * nothing in it can choose where it is written.
 */
export async function readSourceArchive(archive: Buffer, commitSha: string, maxBytes: number): Promise<SourceTree> {
  let content: Buffer;
  try {
    content = await unzip(archive, { maxOutputLength: maxBytes });
  } catch (error) {
    const tooLarge = (error as NodeJS.ErrnoException).code === 'ERR_BUFFER_TOO_LARGE';
    throw new SourceError(tooLarge ? 'The repository is too large for the sandbox.' : 'The source archive is damaged.');
  }
  if (commitOf(content) !== commitSha) throw new SourceError('The source archive belongs to another commit.');

  const tree: SourceTree = new Map();
  const extract = tar.extract();
  extract.on('entry', (header, stream, next) => {
    const chunks: Buffer[] = [];
    stream.on('data', (chunk) => chunks.push(chunk as Buffer));
    stream.on('error', next);
    stream.on('end', () => {
      const path = insideRepository(header.name);
      if (path && tree.size >= MAX_ENTRIES) return next(new SourceError('The repository has too many files for the sandbox.'));
      if (path && header.type === 'file') {
        const mode = (header.mode ?? 0) & 0o100 ? 0o755 : 0o644;
        tree.set(path, { type: 'file', mode, data: Buffer.concat(chunks) });
      } else if (path && header.type === 'symlink' && header.linkname && staysInside(path, header.linkname)) {
        tree.set(path, { type: 'symlink', mode: 0o777, target: header.linkname });
      }
      next();
    });
  });
  try {
    await pipeline(Readable.from([content]), extract);
  } catch (error) {
    throw error instanceof SourceError ? error : new SourceError('The source archive is damaged.');
  }
  if (tree.size === 0) throw new SourceError('The source archive is empty.');
  return tree;
}

/** `git archive`, which GitHub uses, writes the commit id into a global header at the start. */
export function commitOf(content: Buffer): string | null {
  if (content.length < 1024 || content[156] !== 'g'.charCodeAt(0)) return null;
  return /^\d+ comment=([0-9a-f]{40})\n/.exec(content.toString('latin1', 512, 640))?.[1] ?? null;
}

/** Removes the top directory that the archive adds. Null for anything that is not below it. */
function insideRepository(name: string): string | null {
  if (name.startsWith('/') || name.includes('\\') || name.includes('\0')) return null;
  const parts = name.split('/').slice(1).filter((part) => part !== '');
  if (parts.length === 0 || parts.some((part) => part === '.' || part === '..')) return null;
  return parts.join('/');
}

function staysInside(path: string, target: string): boolean {
  if (posix.isAbsolute(target) || target.includes('\0')) return false;
  const resolved = posix.normalize(posix.join(posix.dirname(path), target));
  return resolved !== '..' && !resolved.startsWith('../');
}

/** Packs files for a container, owned by the sandbox user. */
export async function pack(entries: Iterable<[string, SourceEntry]>, directories: string[] = []): Promise<Buffer> {
  const archive = tar.pack();
  const owner = { uid: SANDBOX_UID, gid: SANDBOX_UID, mtime: new Date(0) };
  const chunks: Buffer[] = [];
  const collected = (async () => {
    for await (const chunk of archive) chunks.push(chunk as Buffer);
  })();
  const made = new Set<string>();
  const addDirectory = (path: string) => {
    if (path === '.' || path === '' || made.has(path)) return;
    addDirectory(posix.dirname(path));
    made.add(path);
    archive.entry({ name: `${path}/`, type: 'directory', mode: 0o755, ...owner });
  };
  for (const directory of directories) addDirectory(directory);
  for (const [path, entry] of entries) {
    addDirectory(posix.dirname(path));
    if (entry.type === 'file') archive.entry({ name: path, mode: entry.mode, ...owner }, entry.data);
    else archive.entry({ name: path, type: 'symlink', linkname: entry.target, mode: entry.mode, ...owner });
  }
  archive.finalize();
  await collected;
  return Buffer.concat(chunks);
}

export const textFile = (text: string): SourceEntry => ({ type: 'file', mode: 0o644, data: Buffer.from(text) });

/** The text of a file, or null when it is missing or not a plain file. */
export function readText(tree: SourceTree, path: string): string | null {
  const entry = tree.get(path);
  return entry?.type === 'file' ? entry.data.toString('utf8') : null;
}
