import { COMMIT, githubArchive } from '../test/support/archive';
import { pack, readSourceArchive, readText, SANDBOX_UID } from './source-archive';
import tar from 'tar-stream';

const MB = 1024 * 1024;
const read = async (...args: Parameters<typeof githubArchive>) => readSourceArchive(await githubArchive(...args), COMMIT, MB);

describe('readSourceArchive', () => {
  it('returns the files of the commit without the top directory', async () => {
    const tree = await read({ 'package.json': '{}', 'src/a.ts': 'a' });
    expect([...tree.keys()]).toEqual(['package.json', 'src/a.ts']);
    expect(readText(tree, 'src/a.ts')).toBe('a');
  });

  it('refuses another commit, a damaged archive and one that unpacks to too much', async () => {
    await expect(read({ a: '' }, { commitSha: 'b'.repeat(40) })).rejects.toThrow('another commit');
    await expect(readSourceArchive(Buffer.from('nothing'), COMMIT, MB)).rejects.toThrow('damaged');
    await expect(read({ a: 'x'.repeat(2 * MB) })).rejects.toThrow('too large');
  });

  it('drops entries that would leave the repository', async () => {
    const link = (name: string, linkname: string) => ({ name: `top/${name}`, type: 'symlink' as const, linkname });
    const tree = await read(
      { 'src/a.ts': 'a' },
      {
        extra: [
          { name: 'top/../../etc/passwd' },
          { name: '/etc/cron.d/x' },
          link('ok', 'src/a.ts'),
          link('src/up', '../ok'),
          link('absolute', '/etc/passwd'),
          link('src/out', '../../secret'),
          { name: 'top/device', type: 'character-device' },
          { name: 'top/hard', type: 'link', linkname: '/etc/passwd' },
        ],
      },
    );
    expect([...tree.keys()]).toEqual(['src/a.ts', 'ok', 'src/up']);
  });
});

it('packs files for the sandbox user with all their directories', async () => {
  const archive = await pack([['src/deep/a.ts', { type: 'file', mode: 0o644, data: Buffer.from('a') }]], ['reports']);
  const extract = tar.extract();
  extract.end(archive);
  const headers: tar.Header[] = [];
  for await (const entry of extract) {
    headers.push(entry.header);
    entry.resume();
  }
  expect(headers.map(({ name }) => name)).toEqual(['reports', 'src', 'src/deep', 'src/deep/a.ts'].map((name, index) => (index < 3 ? `${name}/` : name)));
  expect(headers.every(({ uid, gid }) => uid === SANDBOX_UID && gid === SANDBOX_UID)).toBe(true);
});
