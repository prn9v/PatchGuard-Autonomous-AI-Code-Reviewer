import { setTimeout as sleep } from 'node:timers/promises';

/**
 * Spaces out requests and limits how many run at once. After a rate limit,
 * `pauseFor` holds back every request, not only the one that was refused.
 */
export class RequestGate {
  private active = 0;
  private nextStart = 0;
  private readonly waiting: (() => void)[] = [];

  constructor(
    private readonly maxConcurrent: number,
    private readonly minIntervalMs: number,
  ) {}

  async run<T>(work: () => Promise<T>, signal: AbortSignal): Promise<T> {
    while (this.active >= this.maxConcurrent) await new Promise<void>((resolve) => this.waiting.push(resolve));
    this.active += 1;
    try {
      await this.waitForTurn(signal);
      return await work();
    } finally {
      this.active -= 1;
      this.waiting.shift()?.();
    }
  }

  pauseFor(ms: number): void {
    this.nextStart = Math.max(this.nextStart, Date.now() + ms);
  }

  private async waitForTurn(signal: AbortSignal): Promise<void> {
    signal.throwIfAborted();
    for (let wait = this.nextStart - Date.now(); wait > 0; wait = this.nextStart - Date.now()) {
      await sleep(wait, undefined, { signal });
    }
    this.nextStart = Date.now() + this.minIntervalMs;
  }
}
