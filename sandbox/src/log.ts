/** One JSON object per line. Never pass output of sandboxed code or tokens. */
export function log(level: 'info' | 'warn' | 'error', event: string, details: Record<string, unknown> = {}): void {
  const line = JSON.stringify({ time: new Date().toISOString(), level, event, ...details });
  (level === 'info' ? process.stdout : process.stderr).write(`${line}\n`);
}

export const errorMessage = (error: unknown): string => (error instanceof Error ? error.message : String(error));
