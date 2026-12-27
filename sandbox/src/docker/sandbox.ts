import { PassThrough, Writable } from 'node:stream';
import type Docker from 'dockerode';
import tar from 'tar-stream';
import type { ContainerLimits, SandboxConfig } from '../config';
import { errorMessage, log } from '../log';
import { SRC, WORK } from '../projects/plan';
import { OutputBuffer } from '../reports/text';
import { SANDBOX_UID } from '../source-archive';

/** Marks everything this service creates, so that leftovers can be found and removed. */
export const LABEL = 'com.patchguard.sandbox';
const SOURCE = '/source';
const USER = `${SANDBOX_UID}:${SANDBOX_UID}`;
const MAX_REPORT_BYTES = 20 * 1024 * 1024;

export interface ExecRequest {
  command: string[];
  cwd: string;
  env?: Record<string, string>;
  /** Only dependency installation sets this. It leads to the egress proxy and nowhere else. */
  network?: { name: string; proxyUrl: string };
  timeoutMs: number;
}

export interface ExecResult {
  exitCode: number | null;
  timedOut: boolean;
  outOfMemory: boolean;
  durationMs: number;
  stdout: string;
  stderr: string;
}

/** The settings that every container gets, whatever it runs. */
export function hostConfig(limits: ContainerLimits, runtime: string | undefined, mounts: Docker.MountSettings[], network: string): Docker.HostConfig {
  return {
    NetworkMode: network,
    ReadonlyRootfs: true,
    CapDrop: ['ALL'],
    SecurityOpt: ['no-new-privileges:true'],
    Privileged: false,
    Init: true,
    Memory: limits.memoryBytes,
    // The same value as Memory: no swap.
    MemorySwap: limits.memoryBytes,
    NanoCpus: Math.round(limits.cpus * 1e9),
    PidsLimit: limits.pids,
    Ulimits: [
      { Name: 'nofile', Soft: 8_192, Hard: 8_192 },
      { Name: 'core', Soft: 0, Hard: 0 },
    ],
    // Mounted explicitly: no bind mount, so no path of the host and no Docker socket.
    Mounts: mounts,
    Tmpfs: { '/tmp': `rw,exec,nosuid,nodev,size=256m,uid=${SANDBOX_UID},gid=${SANDBOX_UID},mode=700` },
    IpcMode: 'private',
    // Output is read from the stream. The daemon would keep it on the host's disk without a limit.
    LogConfig: { Type: 'none', Config: {} },
    RestartPolicy: { Name: 'no' },
    ...(runtime ? { Runtime: runtime } : {}),
  };
}

/**
 * The containers and volumes of one project. Volumes live in memory with a
 * fixed size and exist only while the holder container runs. The holder stops
 * by itself, so nothing stays behind even if this service disappears.
 */
export class Sandbox {
  private readonly name: string;
  private holder?: Docker.Container;

  private constructor(
    private readonly docker: Docker,
    private readonly config: Pick<SandboxConfig, 'limits' | 'runtime'>,
    private readonly image: string,
    runId: string,
    index: number,
  ) {
    this.name = `patchguard-${runId}-${index}`;
  }

  static async create(
    docker: Docker,
    config: Pick<SandboxConfig, 'limits' | 'runtime'>,
    image: string,
    runId: string,
    index: number,
  ): Promise<Sandbox> {
    const sandbox = new Sandbox(docker, config, image, runId, index);
    try {
      await sandbox.prepare();
      return sandbox;
    } catch (error) {
      await sandbox.destroy();
      throw error;
    }
  }

  /** Writes files into the scratch volume, or into the source that containers can only read. */
  async put(archive: Buffer, target: 'work' | 'source'): Promise<void> {
    await this.holder!.putArchive(archive, { path: target === 'source' ? SOURCE : WORK });
  }

  /** Copies the read-only source into the scratch volume, over the files that were there before. */
  async checkout(timeoutMs: number, signal: AbortSignal): Promise<ExecResult> {
    return this.exec({ command: ['cp', '-a', `${SOURCE}/.`, SRC], cwd: WORK, timeoutMs }, signal);
  }

  /** Runs one command in a container of its own and removes the container afterwards. */
  async exec({ command, cwd, env = {}, network, timeoutMs }: ExecRequest, signal: AbortSignal): Promise<ExecResult> {
    signal.throwIfAborted();
    const proxy = network
      ? { HTTP_PROXY: network.proxyUrl, HTTPS_PROXY: network.proxyUrl, http_proxy: network.proxyUrl, https_proxy: network.proxyUrl }
      : {};
    const container = await this.docker.createContainer({
      Image: this.image,
      Entrypoint: [command[0]!],
      Cmd: command.slice(1),
      User: USER,
      WorkingDir: cwd,
      Env: Object.entries({ HOME: '/tmp', TMPDIR: '/tmp', CI: 'true', NO_COLOR: '1', ...proxy, ...env }).map(([key, value]) => `${key}=${value}`),
      Labels: { [LABEL]: this.name },
      AttachStdout: true,
      AttachStderr: true,
      HostConfig: hostConfig(this.config.limits, this.config.runtime, this.mounts(true), network?.name ?? 'none'),
    });
    const stdout = new OutputBuffer();
    const stderr = new OutputBuffer();
    const startedAt = Date.now();
    let timedOut = false;
    const kill = () => void container.kill().catch(() => undefined);
    const timer = setTimeout(() => {
      timedOut = true;
      kill();
    }, timeoutMs);
    try {
      const stream = await container.attach({ stream: true, stdout: true, stderr: true });
      this.docker.modem.demuxStream(stream, sink(stdout), sink(stderr));
      const drained = new Promise<void>((resolve) => stream.on('end', resolve).on('close', resolve).on('error', () => resolve()));
      signal.addEventListener('abort', kill, { once: true });
      await container.start();
      if (signal.aborted) kill();
      const { StatusCode } = (await container.wait()) as { StatusCode: number };
      const durationMs = Date.now() - startedAt;
      await drained;
      signal.throwIfAborted();
      const { State } = await container.inspect();
      return {
        exitCode: timedOut ? null : StatusCode,
        timedOut,
        outOfMemory: State.OOMKilled,
        durationMs,
        stdout: stdout.toString(),
        stderr: stderr.toString(),
      };
    } finally {
      clearTimeout(timer);
      signal.removeEventListener('abort', kill);
      await this.remove(container);
    }
  }

  /** The text of a file, or of every file in a directory. Empty when it does not exist. */
  async read(path: string): Promise<string[]> {
    let archive: NodeJS.ReadableStream;
    try {
      archive = await this.holder!.getArchive({ path });
    } catch {
      return [];
    }
    const contents: string[] = [];
    let size = 0;
    const extract = tar.extract();
    archive.pipe(extract);
    try {
      for await (const entry of extract) {
        const chunks: Buffer[] = [];
        for await (const chunk of entry) {
          size += (chunk as Buffer).length;
          if (size > MAX_REPORT_BYTES) throw new Error('The report is too large');
          chunks.push(chunk as Buffer);
        }
        // Links are not followed: they could point to any file in the container.
        if (entry.header.type === 'file') contents.push(Buffer.concat(chunks).toString('utf8'));
      }
    } catch (error) {
      log('warn', 'report_unreadable', { sandbox: this.name, reason: errorMessage(error) });
      (archive as unknown as { destroy?: () => void }).destroy?.();
      return [];
    }
    return contents;
  }

  async destroy(): Promise<void> {
    const left = await this.docker.listContainers({ all: true, filters: { label: [`${LABEL}=${this.name}`] } }).catch(() => []);
    for (const { Id } of left) await this.remove(this.docker.getContainer(Id));
    for (const volume of [this.volume('work'), this.volume('source')]) {
      await this.docker.getVolume(volume).remove({ force: true }).catch((error: unknown) => {
        if ((error as { statusCode?: number }).statusCode !== 404) log('warn', 'volume_not_removed', { volume, reason: errorMessage(error) });
      });
    }
  }

  private async prepare(): Promise<void> {
    const size = `size=${this.config.limits.workspaceMb}m`;
    for (const kind of ['work', 'source'] as const) {
      await this.docker.createVolume({
        Name: this.volume(kind),
        Driver: 'local',
        DriverOpts: { type: 'tmpfs', device: 'tmpfs', o: `${size},uid=${SANDBOX_UID},gid=${SANDBOX_UID},mode=755,nosuid,nodev` },
        Labels: { [LABEL]: this.name },
      });
    }
    const lifetime = Math.ceil(this.config.limits.runTimeoutMs / 1_000) + 120;
    this.holder = await this.docker.createContainer({
      Image: this.image,
      Entrypoint: ['sleep'],
      Cmd: [String(lifetime)],
      User: USER,
      Labels: { [LABEL]: this.name },
      HostConfig: hostConfig(this.config.limits, this.config.runtime, this.mounts(false), 'none'),
    });
    await this.holder.start();
  }

  private mounts(readOnlySource: boolean): Docker.MountSettings[] {
    return [
      { Type: 'volume', Source: this.volume('work'), Target: WORK, ReadOnly: false },
      { Type: 'volume', Source: this.volume('source'), Target: SOURCE, ReadOnly: readOnlySource },
    ];
  }

  private volume(kind: 'work' | 'source'): string {
    return `${this.name}-${kind}`;
  }

  private async remove(container: Docker.Container): Promise<void> {
    await container.remove({ force: true, v: true }).catch((error: unknown) => {
      if ((error as { statusCode?: number }).statusCode !== 404) log('warn', 'container_not_removed', { reason: errorMessage(error) });
    });
  }
}

/** Removes what an earlier process of this service left behind. */
export async function removeLeftovers(docker: Docker): Promise<number> {
  const containers = await docker.listContainers({ all: true, filters: { label: [LABEL] } });
  for (const { Id } of containers) await docker.getContainer(Id).remove({ force: true, v: true }).catch(() => undefined);
  const { Volumes } = await docker.listVolumes({ filters: { label: [LABEL] } });
  for (const { Name } of Volumes ?? []) await docker.getVolume(Name).remove({ force: true }).catch(() => undefined);
  return containers.length + (Volumes?.length ?? 0);
}

const sink = (buffer: OutputBuffer): Writable => {
  const stream = new PassThrough();
  stream.on('data', (chunk: Buffer) => buffer.write(chunk));
  return stream;
};
