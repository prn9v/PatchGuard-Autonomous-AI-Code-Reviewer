import { gzipSync } from 'node:zlib';
import tar from 'tar-stream';

export const COMMIT = 'a'.repeat(40);

/** The global header with which `git archive` starts. */
function commitHeader(commitSha: string): Buffer {
  const header = Buffer.alloc(512);
  header.write('pax_global_header', 0);
  header.write('0000666\0', 100);
  header.write('0000000\0', 108);
  header.write('0000000\0', 116);
  header.write('00000000064\0', 124);
  header.write('00000000000\0', 136);
  header.write('        ', 148);
  header.write('g', 156);
  header.write('ustar\x0000', 257);
  const sum = header.reduce((total, byte) => total + byte, 0);
  header.write(`${sum.toString(8).padStart(6, '0')}\0 `, 148);
  const content = Buffer.alloc(512);
  content.write(`52 comment=${commitSha}\n`);
  return Buffer.concat([header, content]);
}

/** An archive like the one GitHub returns for a commit. */
export async function githubArchive(
  files: Record<string, string>,
  { commitSha = COMMIT, extra = [] }: { commitSha?: string; extra?: (Partial<tar.Header> & { name: string })[] } = {},
): Promise<Buffer> {
  const pack = tar.pack();
  for (const [path, text] of Object.entries(files)) pack.entry({ name: `acme-app-${commitSha.slice(0, 7)}/${path}` }, text);
  for (const header of extra) pack.entry(header, '');
  pack.finalize();
  const chunks: Buffer[] = [];
  for await (const chunk of pack) chunks.push(chunk as Buffer);
  return gzipSync(Buffer.concat([commitHeader(commitSha), ...chunks]));
}
