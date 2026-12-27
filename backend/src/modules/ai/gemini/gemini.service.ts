import { setTimeout as sleep } from 'node:timers/promises';
import type { AIMessageChunk } from '@langchain/core/messages';
import { HumanMessage, SystemMessage } from '@langchain/core/messages';
import { ChatGoogleGenerativeAI } from '@langchain/google-genai';
import { Inject, Injectable, Logger } from '@nestjs/common';
import { z } from 'zod';
import type { AppConfig, GeminiConfig } from '../../../config/configuration';
import { APP_CONFIG } from '../../../shared/constants/injection-tokens';
import { errorMessage } from '../../../shared/utils/errors';
import { toGeminiSchema } from './gemini-schema';
import { GeminiError } from './gemini.error';
import { RequestGate } from './request-gate';
import type { TokenMeter } from './token-meter';

const MAX_CONCURRENT_REQUESTS = 4;
const BASE_BACKOFF_MS = 1_000;
const MAX_BACKOFF_MS = 60_000;
/** Asking again rarely helps when two corrected attempts were still malformed. */
const MAX_INVALID_ANSWERS = 3;

export interface StructuredRequest<T> {
  schema: z.ZodType<T>;
  system: string;
  prompt: string;
  /** Receives the tokens of every request, also of failed attempts. */
  meter: TokenMeter;
  /** Stops waiting, retrying and the running request. */
  signal: AbortSignal;
}

/** The only place that talks to Gemini. There is no fallback to another provider. */
@Injectable()
export class GeminiService {
  private readonly logger = new Logger(GeminiService.name);
  private readonly config: GeminiConfig;
  private readonly gate: RequestGate;
  private client?: ChatGoogleGenerativeAI;

  constructor(@Inject(APP_CONFIG) config: AppConfig) {
    this.config = config.gemini;
    const { requestsPerMinute } = config.gemini;
    this.gate = new RequestGate(MAX_CONCURRENT_REQUESTS, requestsPerMinute > 0 ? 60_000 / requestsPerMinute : 0);
  }

  get configured(): boolean {
    return Boolean(this.config.apiKey && this.config.model);
  }

  get model(): string {
    return this.config.model ?? '';
  }

  /** Asks for JSON in the given shape. Returns only answers that pass the Zod schema. */
  async generate<T>({ schema, system, prompt, meter, signal }: StructuredRequest<T>): Promise<T> {
    const responseSchema = toGeminiSchema(schema);
    const messages = [new SystemMessage(system), new HumanMessage(prompt)];
    let invalidAnswers = 0;

    for (let attempt = 0; ; attempt += 1) {
      let failure: GeminiError;
      try {
        let sentAt = 0;
        const answer = await this.gate.run(() => {
          sentAt = performance.now();
          return this.send(messages, responseSchema, signal);
        }, signal);
        const input = answer.usage_metadata?.input_tokens ?? 0;
        // Thinking tokens appear only in the total, and are billed as output.
        const output = Math.max(answer.usage_metadata?.output_tokens ?? 0, (answer.usage_metadata?.total_tokens ?? 0) - input);
        meter.add(input, output, performance.now() - sentAt);

        const parsed = parseAnswer(answer.text, schema);
        if (parsed.ok) return parsed.value;
        invalidAnswers += 1;
        failure = new GeminiError('INVALID_RESPONSE');
        if (invalidAnswers >= MAX_INVALID_ANSWERS) throw failure;
        messages.splice(
          2,
          1,
          new HumanMessage(`Your previous answer was rejected: ${parsed.problem}\nAnswer again with JSON that matches the schema.`),
        );
      } catch (error) {
        signal.throwIfAborted();
        failure = GeminiError.from(error);
        if (failure !== error) {
          // Google's own explanation. It names the request address, which contains no credentials.
          this.logger.warn(`Gemini request failed: ${errorMessage(error).slice(0, 500)}`);
        }
        const outOfTries = attempt >= this.config.maxRetries || invalidAnswers >= MAX_INVALID_ANSWERS;
        if (!failure.retryable || outOfTries) throw failure;
      }
      await this.waitBeforeRetry(failure, attempt, signal);
    }
  }

  private async waitBeforeRetry(failure: GeminiError, attempt: number, signal: AbortSignal): Promise<void> {
    if (failure.kind === 'INVALID_RESPONSE') return;
    const backoff = Math.min(MAX_BACKOFF_MS, BASE_BACKOFF_MS * 2 ** attempt) * (0.5 + Math.random() / 2);
    const wait = failure.retryAfterMs ?? backoff;
    // Longer waits belong to the job queue, which does not hold a worker.
    if (wait > MAX_BACKOFF_MS) throw failure;
    this.logger.warn(`${failure.message} Retrying in ${Math.ceil(wait / 1_000)} s`);
    if (failure.kind === 'RATE_LIMITED') this.gate.pauseFor(wait);
    await sleep(wait, undefined, { signal });
  }

  private async send(
    messages: (SystemMessage | HumanMessage)[],
    responseSchema: Record<string, unknown>,
    signal: AbortSignal,
  ): Promise<AIMessageChunk> {
    const timeout = AbortSignal.timeout(this.config.timeoutMs);
    const either = AbortSignal.any([signal, timeout]);
    try {
      const answer = await this.getClient().invoke(messages, { signal: either, responseSchema: responseSchema as never });
      // An aborted stream can end early without an error.
      either.throwIfAborted();
      return answer;
    } catch (error) {
      if (timeout.aborted && !signal.aborted) throw new GeminiError('TIMEOUT');
      throw error;
    }
  }

  private getClient(): ChatGoogleGenerativeAI {
    if (!this.config.apiKey || !this.config.model) throw new GeminiError('NOT_CONFIGURED');
    this.client ??= new ChatGoogleGenerativeAI({
      apiKey: this.config.apiKey,
      model: this.config.model,
      baseUrl: this.config.apiUrl,
      maxOutputTokens: this.config.maxOutputTokens,
      // Retries happen above, where they know about rate limits and cancellation.
      maxRetries: 0,
      // Only the streaming path of the library cancels the HTTP request on abort.
      streaming: true,
    });
    return this.client;
  }
}

type Parsed<T> = { ok: true; value: T } | { ok: false; problem: string };

function parseAnswer<T>(text: string, schema: z.ZodType<T>): Parsed<T> {
  let json: unknown;
  try {
    json = JSON.parse(text.replace(/^\s*```(?:json)?\s*|\s*```\s*$/g, ''));
  } catch {
    return { ok: false, problem: text ? 'it was not complete, valid JSON.' : 'it was empty.' };
  }
  const result = schema.safeParse(json);
  return result.success
    ? { ok: true, value: result.data }
    : { ok: false, problem: z.prettifyError(result.error).slice(0, 1_000) };
}
