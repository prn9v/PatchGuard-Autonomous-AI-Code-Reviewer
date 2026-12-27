import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { doubleCharge, FIX, PLAN } from './payment-repo';

export type AgentRole = 'planner' | 'classifier' | 'generator' | 'critic' | 'fixer' | 'judge';
export interface GeminiCall {
  role: AgentRole | undefined;
  prompt: string;
  system: string;
  body: { generationConfig: Record<string, unknown> };
  apiKey: string | undefined;
}
type Reply = { status: number; body: object } | { text: string } | { hang: true } | object;

const ROLES: [AgentRole, string][] = [
  ['planner', 'You plan the investigation'],
  ['classifier', 'You classify risk'],
  ['generator', 'You investigate one hypothesis'],
  ['critic', 'You are an independent, sceptical reviewer'],
  ['fixer', 'You write the smallest correct fix'],
  ['judge', 'You compare two descriptions of a defect'],
];

/** The ids that a prompt asks about. */
export const idsIn = (prompt: string, field: 'taskId' | 'findingId'): string[] =>
  [...prompt.matchAll(new RegExp(`"?${field}"?:? "?([0-9a-f-]{36})`, 'g'))].map(([, id]) => id!);

export const verdict = (findingId: string, overrides: object = {}) => ({
  findingId,
  verdict: 'SUPPORTED',
  rejectionReason: 'NONE',
  introducedByPullRequest: true,
  explanation: 'The status is never read before charge().',
  fixAssessment: 'CORRECT',
  severity: 'HIGH',
  confidence: 0.8,
  contextRequests: [],
  ...overrides,
});

/** Answers for an investigation that finds the double charge. */
export const HAPPY_PATH: Record<AgentRole, (call: GeminiCall) => Reply> = {
  planner: () => PLAN,
  classifier: ({ prompt }) => ({
    assessments: idsIn(prompt, 'taskId').map((taskId) => ({
      taskId,
      decision: 'INVESTIGATE',
      riskCategory: 'PAYMENTS',
      priority: 'HIGH',
      rationale: 'The check is gone.',
    })),
  }),
  generator: ({ prompt }) => ({
    findings: prompt.includes('charged twice') ? [doubleCharge()] : [],
    contextRequests: [],
    conclusion: 'Done',
  }),
  critic: ({ prompt }) => ({ reviews: idsIn(prompt, 'findingId').map((id) => verdict(id)) }),
  fixer: () => FIX,
  judge: () => ({ same: false, reason: 'Different' }),
};

/** A local HTTP server that speaks the part of the Gemini API that PatchGuard uses. */
export class FakeGemini {
  calls: GeminiCall[] = [];
  replies: Record<AgentRole, (call: GeminiCall) => Reply | Promise<Reply>> = { ...HAPPY_PATH };
  /** Used up first, whatever is asked. */
  queue: Reply[] = [];
  /** Requests whose client went away before the answer. */
  aborted = 0;

  private readonly server: Server = createServer((request, response) => {
    const chunks: Buffer[] = [];
    request.on('data', (chunk: Buffer) => chunks.push(chunk));
    request.on('end', () => {
      void (async () => {
        const body = JSON.parse(Buffer.concat(chunks).toString('utf8'));
        const system: string = body.systemInstruction?.parts?.[0]?.text ?? '';
        const prompt: string = body.contents.map((content: { parts: { text: string }[] }) => content.parts.map(({ text }) => text).join('')).join('\n');
        const role = ROLES.find(([, marker]) => system.includes(marker))?.[0];
        const call = { role, prompt, system, body, apiKey: request.headers['x-goog-api-key'] as string | undefined };
        this.calls.push(call);
        response.on('close', () => {
          if (!response.writableEnded) this.aborted += 1;
        });
        const reply = (this.queue.shift() ?? (role ? await this.replies[role](call) : {})) as Record<string, unknown>;
        if ('hang' in reply) return;
        if (typeof reply.status === 'number') {
          response.writeHead(reply.status, { 'Content-Type': 'application/json' }).end(JSON.stringify(reply.body));
          return;
        }
        const text = typeof reply.text === 'string' ? reply.text : JSON.stringify(reply);
        const half = Math.ceil(text.length / 2);
        response.writeHead(200, { 'Content-Type': 'text/event-stream' });
        const send = (part: string, candidatesTokenCount: number, last = false) =>
          response.write(
            `data: ${JSON.stringify({
              candidates: [{ index: 0, content: { role: 'model', parts: [{ text: part }] }, ...(last ? { finishReason: 'STOP' } : {}) }],
              // 7 thinking tokens show up only in the total.
              usageMetadata: { promptTokenCount: 100, candidatesTokenCount, totalTokenCount: 107 + candidatesTokenCount },
            })}\r\n\r\n`,
          );
        send(text.slice(0, half), 10);
        send(text.slice(half), 20, true);
        response.end();
      })();
    });
  });

  async start(port = 0): Promise<string> {
    await new Promise<void>((resolve) => this.server.listen(port, '127.0.0.1', resolve));
    return `http://127.0.0.1:${(this.server.address() as AddressInfo).port}`;
  }

  async stop(): Promise<void> {
    this.server.closeAllConnections();
    await new Promise((resolve) => this.server.close(resolve));
  }

  reset(): void {
    this.calls = [];
    this.queue = [];
    this.aborted = 0;
    this.replies = { ...HAPPY_PATH };
  }

  countOf(role: AgentRole): number {
    return this.calls.filter((call) => call.role === role).length;
  }
}
