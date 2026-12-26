import { randomUUID } from 'node:crypto';
import { setTimeout as sleep } from 'node:timers/promises';
import { Inject, Injectable, Logger } from '@nestjs/common';
import type { AppConfig, SandboxConfig } from '../../config/configuration';
import { APP_CONFIG } from '../../shared/constants/injection-tokens';
import { errorMessage } from '../../shared/utils/errors';
import { runViewSchema, type SandboxRequest, type SandboxResult } from './sandbox.contract';

const REQUEST_TIMEOUT_MS = 60_000;
const POLL_MS = 1_000;
const MAX_POLL_MS = 5_000;
/** Status requests in a row that may fail before the run is given up. */
const MAX_POLL_FAILURES = 5;

/** The sandbox could not run the code. The message is shown to people. */
export class SandboxError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SandboxError';
  }
}

/**
 * The only connection to the sandbox service. It sends a source archive and
 * file names. There is no way to send a command or a credential.
 */
@Injectable()
export class SandboxClient {
  private readonly logger = new Logger(SandboxClient.name);
  private readonly config: SandboxConfig;

  constructor(@Inject(APP_CONFIG) config: AppConfig) {
    this.config = config.sandbox;
  }

  get enabled(): boolean {
    return Boolean(this.config.url);
  }

  get maxArchiveBytes(): number {
    return this.config.maxArchiveBytes;
  }

  async run(request: SandboxRequest, archive: Buffer, signal: AbortSignal): Promise<SandboxResult> {
    const id = randomUUID();
    const startedAt = Date.now();
    const path = `/v1/runs/${id}`;
    try {
      await this.send('POST', '/v1/runs', signal, { id, ...request });
      await this.send('PUT', `${path}/source`, signal, archive);
      const result = await this.waitFor(path, startedAt + this.config.timeoutMs, signal);
      this.logger.log(`Sandbox run ${id} of ${request.commitSha} finished after ${Date.now() - startedAt} ms`);
      return result;
    } catch (error) {
      signal.throwIfAborted();
      this.logger.warn(`Sandbox run ${id} of ${request.commitSha} failed: ${errorMessage(error)}`);
      throw error;
    } finally {
      // Also stops the containers of a run that is still going.
      await this.send('DELETE', path, AbortSignal.timeout(5_000)).catch(() => undefined);
    }
  }

  private async waitFor(path: string, deadline: number, signal: AbortSignal): Promise<SandboxResult> {
    let failures = 0;
    for (let wait = POLL_MS; Date.now() < deadline; wait = Math.min(wait * 1.5, MAX_POLL_MS)) {
      await sleep(wait, undefined, { signal });
      let answer: unknown;
      try {
        answer = await (await this.send('GET', path, signal)).json();
        failures = 0;
      } catch (error) {
        failures += 1;
        if (failures >= MAX_POLL_FAILURES || error instanceof UnknownRunError) throw error;
        continue;
      }
      const view = runViewSchema.safeParse(answer);
      if (!view.success) throw new SandboxError('The sandbox returned a result that PatchGuard cannot read.');
      const { state, result, error } = view.data;
      if (state === 'FAILED') throw new SandboxError(error ?? 'The sandbox could not run this commit.');
      if (state === 'FINISHED' && result) return result;
    }
    throw new SandboxError('The sandbox did not finish in time.');
  }

  private async send(method: string, path: string, signal: AbortSignal, body?: object | Buffer): Promise<Response> {
    const binary = Buffer.isBuffer(body);
    let response: Response;
    try {
      response = await fetch(`${this.config.url}${path}`, {
        method,
        headers: {
          Authorization: `Bearer ${this.config.token}`,
          ...(body ? { 'Content-Type': binary ? 'application/gzip' : 'application/json' } : {}),
        },
        body: binary ? new Uint8Array(body) : body && JSON.stringify(body),
        redirect: 'error',
        signal: AbortSignal.any([signal, AbortSignal.timeout(REQUEST_TIMEOUT_MS)]),
      });
    } catch (error) {
      signal.throwIfAborted();
      this.logger.warn(`Sandbox ${method} failed: ${errorMessage(error)}`);
      throw new SandboxError('The sandbox service cannot be reached.');
    }
    if (response.ok) return response;
    await response.body?.cancel();
    if (response.status === 404) throw new UnknownRunError();
    if (response.status === 401) throw new SandboxError('The sandbox service refused the token. Check SANDBOX_TOKEN.');
    if (response.status === 413) throw new SandboxError('The repository is too large for the sandbox.');
    throw new SandboxError(`The sandbox service answered with status ${response.status}.`);
  }
}

/** The service was restarted and forgot its runs. */
class UnknownRunError extends SandboxError {
  constructor() {
    super('The sandbox service was restarted during the run.');
  }
}
