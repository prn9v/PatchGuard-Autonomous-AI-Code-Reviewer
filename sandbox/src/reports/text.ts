import { SRC } from '../projects/plan';

// eslint-disable-next-line no-control-regex
const ANSI = /\u001b\[[0-9;?]*[ -/]*[@-~]/g;
// eslint-disable-next-line no-control-regex
const CONTROL = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g;

/** Plain text with paths relative to the repository. */
export const cleanOutput = (output: string): string =>
  output.replace(ANSI, '').replace(/\r\n?/g, '\n').replace(CONTROL, '').replaceAll(`${SRC}/`, '');

/**
 * Collects output of any length in a fixed amount of memory. The start shows
 * what ran and the end shows why it stopped, so the middle is left out.
 */
export class OutputBuffer {
  private head = Buffer.alloc(0);
  private tail = Buffer.alloc(0);
  private total = 0;

  constructor(
    private readonly headBytes = 16 * 1024,
    private readonly tailBytes = 48 * 1024,
  ) {}

  write(chunk: Buffer): void {
    this.total += chunk.length;
    const missing = this.headBytes - this.head.length;
    if (missing > 0) this.head = Buffer.concat([this.head, chunk.subarray(0, missing)]);
    const rest = chunk.subarray(Math.max(0, missing));
    if (rest.length > 0) this.tail = Buffer.concat([this.tail, rest.subarray(-this.tailBytes)]).subarray(-this.tailBytes);
  }

  toString(): string {
    const omitted = this.total - this.head.length - this.tail.length;
    const gap = omitted > 0 ? `\n[${omitted} bytes left out]\n` : '';
    return cleanOutput(`${this.head.toString('utf8')}${gap}${this.tail.toString('utf8')}`);
  }
}
