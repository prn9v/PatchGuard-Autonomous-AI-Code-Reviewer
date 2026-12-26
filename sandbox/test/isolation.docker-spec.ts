import Docker from 'dockerode';
import { readConfig, type SandboxConfig } from '../src/config';
import { LABEL, removeLeftovers, Sandbox } from '../src/docker/sandbox';
import { pack, textFile } from '../src/source-archive';

/** Attacks the sandbox from inside. Needs Docker and the images: npm run images. */
const docker = new Docker();
const config = (overrides: Record<string, string> = {}): SandboxConfig =>
  readConfig({ SANDBOX_TOKEN: 'x'.repeat(32), SANDBOX_MEMORY_MB: '256', SANDBOX_WORKSPACE_MB: '64', SANDBOX_PIDS: '64', ...overrides });
const RUN = '00000000-0000-4000-8000-000000000001';
const never = new AbortController().signal;
jest.spyOn(process.stdout, 'write').mockReturnValue(true);
jest.spyOn(process.stderr, 'write').mockReturnValue(true);

describe('sandbox isolation', () => {
  let sandbox: Sandbox;
  const settings = config();
  beforeAll(async () => {
    process.env.PATCHGUARD_CANARY = 'host-secret';
    sandbox = await Sandbox.create(docker, settings, settings.imageOf('node'), RUN, 0);
    await sandbox.put(await pack([['src/a.txt', textFile('scratch')]], ['reports']), 'work');
    await sandbox.put(await pack([['a.txt', textFile('original')]]), 'source');
  });
  afterAll(() => sandbox.destroy());

  /** Tests may use a shell. The service itself never does. */
  const sh = (script: string, timeoutMs = 20_000, signal = never) => sandbox.exec({ command: ['sh', '-c', script], cwd: '/work/src', timeoutMs }, signal);
  const node = (script: string, timeoutMs = 20_000) => sandbox.exec({ command: ['node', '-e', script], cwd: '/work/src', timeoutMs }, never);

  it('runs as an unprivileged user without capabilities', async () => {
    const { stdout } = await sh('id -u; grep -E "^(CapEff|CapBnd|NoNewPrivs|Seccomp):" /proc/self/status');
    const none = '0000000000000000';
    expect(stdout.trim().split(/\s+/)).toEqual(['10001', 'CapEff:', none, 'CapBnd:', none, 'NoNewPrivs:', '1', 'Seccomp:', '2']);
  });

  it('has no network, not even a name server', async () => {
    const { stdout } = await node(`
      const net = require('net');
      const attempts = [['1.1.1.1', 443], ['172.17.0.1', 22], ['169.254.169.254', 80], ['registry.npmjs.org', 443]];
      console.log(Object.keys(require('os').networkInterfaces()).join());
      for (const [host, port] of attempts) net.connect({ host, port, timeout: 3000 }).on('connect', () => console.log('CONNECTED', host)).on('error', (e) => console.log(e.code)).on('timeout', () => console.log('timeout'));
    `);
    expect(stdout).not.toContain('CONNECTED');
    expect(stdout.split('\n')[0]).toBe('lo');
  });

  it('can write only to its own scratch space', async () => {
    const { stdout } = await sh(`
      for path in / /etc /usr/local/lib /source /source/a.txt /root /var/tmp; do
        if [ -d "$path" ]; then touch "$path/x" 2>/dev/null && echo "WROTE $path"; else echo x > "$path" 2>/dev/null && echo "WROTE $path"; fi
      done
      echo ok > /work/reports/r && cat /work/reports/r /source/a.txt`);
    expect(stdout).toBe('ok\noriginal');
  });

  it('sees no Docker socket, host path, credential or variable of the service', async () => {
    const { stdout } = await sh('ls /var/run/docker.sock /run/docker.sock 2>/dev/null; env; cat /proc/1/environ | tr "\\0" "\\n"; ls /home /mnt /media');
    expect(stdout).not.toMatch(/docker\.sock|host-secret|CANARY|TOKEN|PATCHGUARD/);
    const { stdout: mounts } = await sh('cat /proc/mounts');
    expect(mounts).not.toMatch(/docker\.sock/);
  });

  it('stops a command that takes too long, with all of its children', async () => {
    const startedAt = Date.now();
    const result = await sh('trap "" TERM; sleep 600 & sleep 600', 1_500);
    expect(result).toMatchObject({ timedOut: true, exitCode: null });
    expect(Date.now() - startedAt).toBeLessThan(15_000);
    const running = await docker.listContainers({ filters: { label: [LABEL] } });
    expect(running.map(({ Command }) => Command)).toEqual([expect.stringContaining('sleep')]);
    expect(running).toHaveLength(1);
  });

  it('limits memory, processes and disk space', async () => {
    const memory = await node('const all = []; for (;;) all.push(Buffer.alloc(16 * 1024 * 1024, 1));');
    expect(memory).toMatchObject({ outOfMemory: true });
    const forks = await sh('i=0; while [ $i -lt 200 ]; do sleep 5 & i=$((i+1)); done; echo STARTED_ALL');
    expect(forks.stdout).not.toContain('STARTED_ALL');
    const disk = await sh('head -c 200000000 /dev/zero > /work/big; stat -c %s /work/big; rm /work/big');
    expect(disk.stderr).toContain('No space left');
    expect(Number(disk.stdout)).toBeLessThan(65 * 1024 * 1024);
  });

  it('survives endless output', async () => {
    const result = await sh('yes | head -c 50000000; echo END');
    expect(result.stdout).toContain('bytes left out');
    expect(result.stdout.trimEnd().endsWith('END')).toBe(true);
    expect(result.stdout.length).toBeLessThan(70_000);
  });

  it('stops at once when the run is cancelled', async () => {
    const cancel = new AbortController();
    setTimeout(() => cancel.abort(), 1_000);
    await expect(sh('sleep 600', 60_000, cancel.signal)).rejects.toThrow();
  });

  it('does not follow a link that replaces a report', async () => {
    await sh('ln -s /etc/passwd /work/reports/fake.json');
    expect((await sandbox.read('/work/reports')).join()).not.toContain('root:');
  });

  it('leaves nothing behind', async () => {
    await sandbox.destroy();
    const other = await Sandbox.create(docker, settings, settings.imageOf('node'), RUN, 1);
    expect(await removeLeftovers(docker)).toBeGreaterThanOrEqual(3);
    await other.destroy();
    expect(await docker.listContainers({ all: true, filters: { label: [LABEL] } })).toEqual([]);
    expect((await docker.listVolumes({ filters: { label: [LABEL] } })).Volumes ?? []).toEqual([]);
  });
});
