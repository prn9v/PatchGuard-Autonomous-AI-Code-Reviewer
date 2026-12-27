/** Reads repeatedly until the value is as expected. */
export async function until<T>(read: () => Promise<T> | T, done: (value: T) => boolean, what: string, timeoutMs = 20_000): Promise<T> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const value = await read();
    if (done(value)) return value;
    await new Promise((resolve) => setTimeout(resolve, 40));
  }
  throw new Error(`Timed out waiting for ${what}: ${JSON.stringify(await read(), (_k, v: unknown) => (typeof v === 'bigint' ? String(v) : v))}`);
}
