import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';
import { connect } from 'node:net';
import type { RunResult } from './contract';
import { createEgressProxy } from './egress/proxy';
import { SourceError } from './errors';
import { RunRegistry } from './run-registry';
import { createServer } from './server';

const TOKEN = 't'.repeat(32);
const ID = '3f0e7b52-7c1e-4b7e-9d8e-0a3f5c6d7e8f';
const result: RunResult = { commitSha: 'a'.repeat(40), projects: [], notes: [] };
jest.spyOn(process.stdout, 'write').mockReturnValue(true);
jest.spyOn(process.stderr, 'write').mockReturnValue(true);

describe('internal interface', () => {
  const execute = jest.fn();
  let registry: RunRegistry;
  let server: Server;
  let base: string;

  beforeEach(async () => {
    execute.mockReset().mockResolvedValue(result);
    registry = new RunRegistry(execute, 1);
    server = createServer(registry, { token: TOKEN, maxArchiveBytes: 1_000, ping: () => Promise.resolve() }).listen(0, '127.0.0.1');
    await new Promise((resolve) => server.once('listening', resolve));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });
  afterEach(() => new Promise((resolve) => server.close(resolve)));

  const call = (method: string, path: string, body?: BodyInit, type = 'application/json', token = TOKEN) =>
    fetch(`${base}${path}`, { method, body, headers: { Authorization: `Bearer ${token}`, 'Content-Type': type } });
  const create = (extra: object = {}, id = ID) =>
    call('POST', '/v1/runs', JSON.stringify({ id, commitSha: 'a'.repeat(40), changedFiles: ['a.ts'], ...extra }));
  const send = (id = ID, body = 'archive', type = 'application/gzip') => call('PUT', `/v1/runs/${id}/source`, body, type);
  const state = async (id = ID) => ((await (await call('GET', `/v1/runs/${id}`)).json()) as { state: string }).state;

  it('refuses every request without the token, except the health check', async () => {
    for (const token of ['', 'wrong', `${TOKEN}x`]) {
      expect((await call('POST', '/v1/runs', '{}', undefined, token)).status).toBe(401);
      expect((await call('GET', `/v1/runs/${ID}`, undefined, undefined, token)).status).toBe(401);
    }
    expect((await fetch(`${base}/health`)).status).toBe(200);
  });

  it('runs a commit once its source has arrived', async () => {
    expect((await create()).status).toBe(201);
    expect(await state()).toBe('WAITING_FOR_SOURCE');
    expect((await send()).status).toBe(202);
    const view = await (await call('GET', `/v1/runs/${ID}`)).json();
    expect(view).toEqual({ id: ID, state: 'FINISHED', result, error: null });
    expect((await send()).status).toBe(409);
    expect((await create()).status).toBe(409);
    expect((await call('DELETE', `/v1/runs/${ID}`)).status).toBe(204);
    expect((await call('GET', `/v1/runs/${ID}`)).status).toBe(404);
  });

  it('has no way to pass a command, an image or an option', async () => {
    for (const extra of [{ command: ['sh'] }, { image: 'evil' }, { network: 'host' }]) expect((await create(extra)).status).toBe(400);
    expect((await create({ changedFiles: [] })).status).toBe(400);
    expect((await create({ commitSha: 'main' })).status).toBe(400);
  });

  it('refuses a source that is too large or of another type', async () => {
    await create();
    expect((await send(ID, 'x'.repeat(2_000))).status).toBe(413);
    expect((await send(ID, '{}', 'text/plain')).status).toBe(415);
  });

  it('runs a limited number at a time and stops what is removed', async () => {
    const second = '9f0e7b52-7c1e-4b7e-9d8e-0a3f5c6d7e8f';
    let aborted = false;
    execute.mockImplementationOnce((_request, _archive, signal: AbortSignal) => new Promise((_resolve, reject) => signal.addEventListener('abort', () => {
      aborted = true;
      reject(new Error('aborted'));
    })));
    await create();
    await create({}, second);
    await send();
    await send(second);
    expect([await state(), await state(second)]).toEqual(['RUNNING', 'QUEUED']);
    await call('DELETE', `/v1/runs/${ID}`);
    expect(aborted).toBe(true);
    expect(await state(second)).toBe('FINISHED');
  });

  it('passes on reasons about the source, and hides others', async () => {
    execute.mockRejectedValueOnce(new SourceError('The repository is too large for the sandbox.'));
    await create();
    await send();
    expect(registry.view(ID)).toMatchObject({ state: 'FAILED', error: 'The repository is too large for the sandbox.' });
    await call('DELETE', `/v1/runs/${ID}`);
    execute.mockRejectedValueOnce(new Error('connect /var/run/docker.sock'));
    await create();
    await send();
    expect(registry.view(ID)).toMatchObject({ state: 'FAILED', error: 'The sandbox could not run this commit.' });
  });
});

describe('egress proxy', () => {
  const ask = async (server: Server, request: string): Promise<string> => {
    const { port } = server.address() as AddressInfo;
    return new Promise((resolve, reject) => {
      const socket = connect(port, '127.0.0.1', () => socket.write(request));
      socket.once('data', (data) => {
        resolve(data.toString().split('\r\n')[0]!);
        socket.destroy();
      });
      socket.on('error', reject);
    });
  };

  it('refuses hosts, addresses, ports and plain HTTP that are not allowed', async () => {
    const server = createEgressProxy(['registry.npmjs.org']).listen(0, '127.0.0.1');
    await new Promise((resolve) => server.once('listening', resolve));
    const tunnel = (target: string) => ask(server, `CONNECT ${target} HTTP/1.1\r\nHost: ${target}\r\n\r\n`);
    for (const target of ['evil.example:443', 'registry.npmjs.org.evil.example:443', 'registry.npmjs.org:22', '169.254.169.254:443', 'postgres:5432', 'x']) {
      expect(await tunnel(target)).toBe('HTTP/1.1 403 Forbidden');
    }
    expect(await ask(server, 'GET http://registry.npmjs.org/ HTTP/1.1\r\nHost: registry.npmjs.org\r\n\r\n')).toBe('HTTP/1.1 403 Forbidden');
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
  });
});
