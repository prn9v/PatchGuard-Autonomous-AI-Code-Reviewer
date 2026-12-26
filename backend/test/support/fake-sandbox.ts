import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { SandboxProject, SandboxRequest, SandboxStep, SandboxTest } from '../../src/modules/sandbox/sandbox.contract';
import { SANDBOX_TOKEN } from './constants';

export const sandboxTest = (overrides: Partial<SandboxTest> = {}): SandboxTest => ({
  name: 'charges once',
  file: 'test/payments/payment.service.spec.ts',
  status: 'PASSED',
  message: null,
  ...overrides,
});

export const testStep = (tests: SandboxTest[], overrides: Partial<SandboxStep> = {}): SandboxStep => {
  const failed = tests.some(({ status }) => status === 'FAILED');
  return {
    kind: 'test',
    tool: 'Jest',
    command: ['npx', 'jest'],
    outcome: failed ? 'FAILED' : 'PASSED',
    exitCode: failed ? 1 : 0,
    durationMs: 1_234.5,
    stdout: 'ran the tests',
    stderr: '',
    tests,
    testCount: tests.length,
    issues: [],
    ...overrides,
  };
};

export const nodeProject = (...steps: SandboxStep[]): SandboxProject => ({
  ecosystem: 'node',
  root: '',
  environment: 'Node.js 22',
  notes: [],
  steps,
});

type Answer = { projects: SandboxProject[] } | { error: string } | { hang: true };

/** A local HTTP server that speaks the sandbox service's protocol without running anything. */
export class FakeSandbox {
  runs: (SandboxRequest & { id: string; archive: string })[] = [];
  deleted: string[] = [];
  answer: (run: SandboxRequest) => Answer = () => ({ projects: [nodeProject(testStep([sandboxTest()]))] });

  private readonly server: Server = createServer((request, response) => void this.handle(request, response));

  async start(): Promise<string> {
    await new Promise<void>((resolve) => this.server.listen(0, '127.0.0.1', resolve));
    return `http://127.0.0.1:${(this.server.address() as AddressInfo).port}`;
  }

  async stop(): Promise<void> {
    this.server.closeAllConnections();
    await new Promise((resolve) => this.server.close(resolve));
  }

  reset(): void {
    this.runs = [];
    this.deleted = [];
    this.answer = () => ({ projects: [nodeProject(testStep([sandboxTest()]))] });
  }

  private async handle(request: IncomingMessage, response: ServerResponse): Promise<void> {
    const reply = (status: number, body: object = {}) =>
      response.writeHead(status, { 'Content-Type': 'application/json' }).end(status === 204 ? undefined : JSON.stringify(body));
    if (request.headers.authorization !== `Bearer ${SANDBOX_TOKEN}`) return void reply(401);
    const chunks: Buffer[] = [];
    for await (const chunk of request) chunks.push(chunk as Buffer);
    const text = Buffer.concat(chunks).toString('utf8');
    if (request.method === 'POST') {
      this.runs.push({ ...(JSON.parse(text) as SandboxRequest & { id: string }), archive: '' });
      return void reply(201);
    }
    const id = request.url!.split('/')[3]!;
    const run = this.runs.find((candidate) => candidate.id === id);
    if (!run) return void reply(404);
    if (request.method === 'PUT') {
      run.archive = text;
      return void reply(202);
    }
    if (request.method === 'DELETE') {
      this.deleted.push(id);
      return void reply(204);
    }
    const answer = this.answer(run);
    if ('hang' in answer) reply(200, { id, state: 'RUNNING', result: null, error: null });
    else if ('error' in answer) reply(200, { id, state: 'FAILED', result: null, error: answer.error });
    else reply(200, { id, state: 'FINISHED', result: { commitSha: run.commitSha, projects: answer.projects, notes: [] }, error: null });
  }
}
