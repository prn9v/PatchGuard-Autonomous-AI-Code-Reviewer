import type { TokenUsage } from '../state/investigation.types';

/** One answered request. */
export interface GeminiCall {
  inputTokens: number;
  outputTokens: number;
  /** Milliseconds. */
  executionTime: number;
}

/** Adds up the tokens of one agent step, including requests whose answer could not be used. */
export class TokenMeter {
  readonly usage: TokenUsage = { inputTokens: 0, outputTokens: 0, requests: 0 };
  readonly calls: GeminiCall[] = [];

  add(inputTokens: number, outputTokens: number, executionTime = 0): void {
    this.usage.inputTokens += inputTokens;
    this.usage.outputTokens += outputTokens;
    this.usage.requests += 1;
    this.calls.push({ inputTokens, outputTokens, executionTime });
  }
}
