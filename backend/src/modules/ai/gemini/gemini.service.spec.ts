import { Logger } from '@nestjs/common';
import { z } from 'zod';
import { FakeGemini } from '../../../../test/support/fake-gemini';
import type { AppConfig } from '../../../config/configuration';
import { criticOutputSchema, generatorOutputSchema, plannerOutputSchema } from '../schemas/agent-output.schemas';
import { toGeminiSchema } from './gemini-schema';
import { GeminiError } from './gemini.error';
import { GeminiService } from './gemini.service';
import { RequestGate } from './request-gate';
import { TokenMeter } from './token-meter';

const schema = z.object({ answer: z.string().max(10) });

describe('GeminiService', () => {
  const server = new FakeGemini();
  let apiUrl: string;
  let meter: TokenMeter;

  beforeAll(async () => {
    apiUrl = await server.start();
    jest.spyOn(Logger.prototype, 'warn').mockImplementation();
  });
  afterAll(() => server.stop());
  beforeEach(() => {
    server.reset();
    meter = new TokenMeter();
  });

  const service = (overrides: Partial<AppConfig['gemini']> = {}) =>
    new GeminiService({
      gemini: { apiKey: 'test-key', model: 'gemini-test', apiUrl, timeoutMs: 5_000, maxRetries: 2, requestsPerMinute: 0, maxOutputTokens: 2_048, ...overrides },
    } as AppConfig);
  const ask = (gemini = service(), signal = new AbortController().signal) =>
    gemini.generate({ schema, system: 'rules', prompt: 'question', meter, signal });
  const error = (status: number, message: string, details: object[] = []) => ({ status, body: { error: { code: status, message, details } } });

  it('returns validated JSON and counts tokens, including thinking', async () => {
    server.queue = [{ answer: 'yes' }];
    await expect(ask()).resolves.toEqual({ answer: 'yes' });
    expect(meter.usage).toEqual({ inputTokens: 100, outputTokens: 27, requests: 1 });
    const [call] = server.calls;
    expect(call).toMatchObject({ apiKey: 'test-key', system: 'rules', prompt: 'question' });
    expect(call?.body.generationConfig).toMatchObject({
      responseMimeType: 'application/json',
      maxOutputTokens: 2_048,
      responseSchema: { type: 'object', required: ['answer'], properties: { answer: { type: 'string' } } },
    });
  });

  it('explains what was wrong when an answer does not match, and asks again', async () => {
    server.queue = [{ text: '{"answer": ' }, { answer: 'far too long to be valid' }, { answer: 'ok' }];
    await expect(ask()).resolves.toEqual({ answer: 'ok' });
    expect(server.calls[1]?.prompt).toContain('not complete, valid JSON');
    expect(server.calls[2]?.prompt).toContain('answer');
    expect(meter.usage.requests).toBe(3);
  });

  it('gives up after three malformed answers', async () => {
    server.queue = [{ text: 'no' }, { text: 'no' }, { text: 'no' }, { answer: 'late' }];
    await expect(ask(service({ maxRetries: 10 }))).rejects.toMatchObject({ kind: 'INVALID_RESPONSE' });
    expect(server.calls).toHaveLength(3);
  });

  it('waits as long as Gemini asks after a rate limit, then retries', async () => {
    server.queue = [error(429, 'Slow down', [{ '@type': 'type.googleapis.com/google.rpc.RetryInfo', retryDelay: '0.3s' }]), { answer: 'ok' }];
    const startedAt = Date.now();
    await expect(ask()).resolves.toEqual({ answer: 'ok' });
    expect(Date.now() - startedAt).toBeGreaterThanOrEqual(290);
  });

  it('retries server errors up to the limit', async () => {
    server.queue = [error(503, 'Overloaded'), error(500, 'Oops')];
    await expect(ask(service({ maxRetries: 1 }))).rejects.toMatchObject({ kind: 'UNAVAILABLE', retryable: true });
    expect(server.calls).toHaveLength(2);
  });

  it.each([
    [error(400, 'API key not valid. Please pass a valid API key.'), 'AUTHENTICATION'],
    [error(403, 'Forbidden'), 'AUTHENTICATION'],
    [error(404, 'models/x is not found'), 'MODEL_NOT_FOUND'],
    [error(400, 'Bad schema'), 'BAD_REQUEST'],
    [error(429, 'Quota', [{ violations: [{ quotaId: 'GenerateRequestsPerDayPerProject' }] }]), 'QUOTA_EXHAUSTED'],
  ])('does not retry %j', async (reply, kind) => {
    server.queue = [reply];
    const failure: unknown = await ask().catch((reason: unknown) => reason);
    expect(failure).toBeInstanceOf(GeminiError);
    expect(failure).toMatchObject({ kind, retryable: false });
    expect(server.calls).toHaveLength(1);
  });

  it('stops a request that takes too long and closes its connection', async () => {
    server.queue = [{ hang: true }];
    await expect(ask(service({ timeoutMs: 100, maxRetries: 0 }))).rejects.toMatchObject({ kind: 'TIMEOUT' });
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(server.aborted).toBe(1);
  });

  it('stops at once when the review is cancelled', async () => {
    server.queue = [{ hang: true }];
    const controller = new AbortController();
    const reason = new Error('cancelled');
    setTimeout(() => controller.abort(reason), 50);
    await expect(ask(service(), controller.signal)).rejects.toBe(reason);
    expect(server.calls).toHaveLength(1);
  });

  it('never falls back to something else without credentials', async () => {
    const gemini = service({ apiKey: undefined, model: undefined });
    expect(gemini.configured).toBe(false);
    await expect(ask(gemini)).rejects.toMatchObject({ kind: 'NOT_CONFIGURED' });
    expect(server.calls).toHaveLength(0);
  });
});

describe('RequestGate', () => {
  it('limits concurrency and spaces out requests', async () => {
    const gate = new RequestGate(2, 20);
    const signal = new AbortController().signal;
    let active = 0;
    let most = 0;
    const starts: number[] = [];
    await Promise.all(
      Array.from({ length: 5 }, () =>
        gate.run(async () => {
          starts.push(Date.now());
          most = Math.max(most, (active += 1));
          await new Promise((resolve) => setTimeout(resolve, 60));
          active -= 1;
        }, signal),
      ),
    );
    expect(most).toBe(2);
    expect(starts[1]! - starts[0]!).toBeGreaterThanOrEqual(18);
  });
});

it.each([plannerOutputSchema, generatorOutputSchema, criticOutputSchema])(
  'sends only schema keywords that Gemini supports',
  (output) => {
    const keywords = new Set<string>();
    const collect = (node: Record<string, unknown>) => {
      for (const [key, value] of Object.entries(node)) {
        keywords.add(key);
        if (key === 'properties') Object.values(value as object).forEach(collect);
        if (key === 'items') collect(value as Record<string, unknown>);
      }
    };
    collect(toGeminiSchema(output));
    expect([...keywords].sort()).toEqual(expect.arrayContaining(['items', 'properties', 'required', 'type']));
    for (const keyword of keywords) {
      expect(['description', 'enum', 'items', 'properties', 'required', 'type']).toContain(keyword);
    }
  },
);
