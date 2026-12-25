import type { TokenUsage } from '../state/investigation.types';

/** Adds up the tokens of one agent step, including requests whose answer could not be used. */
export class TokenMeter {
  readonly usage: TokenUsage = { inputTokens: 0, outputTokens: 0, requests: 0 };

  add(inputTokens: number, outputTokens: number): void {
    this.usage.inputTokens += inputTokens;
    this.usage.outputTokens += outputTokens;
    this.usage.requests += 1;
  }
}
