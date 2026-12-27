/** A failed GitHub request. The message never includes tokens or response bodies. */
export class GithubApiError extends Error {
  constructor(
    message: string,
    readonly status: number | undefined,
    /** Whether the same request may succeed later. */
    readonly retryable: boolean,
    /** How long GitHub asks us to wait, when it says so. */
    readonly retryAfterMs?: number,
  ) {
    super(message);
    this.name = 'GithubApiError';
  }

  static fromResponse(method: string, path: string, response: Response): GithubApiError {
    const { status, headers } = response;
    const rateLimited =
      status === 429 ||
      (status === 403 &&
        (headers.get('x-ratelimit-remaining') === '0' || headers.has('retry-after')));
    return new GithubApiError(
      `GitHub ${method} ${path} returned ${status}${rateLimited ? ' (rate limited)' : ''}`,
      status,
      rateLimited || status >= 500 || status === 408,
      rateLimited ? waitTime(headers) : undefined,
    );
  }
}

function waitTime(headers: Headers): number | undefined {
  const seconds = Number(headers.get('retry-after') ?? NaN);
  if (Number.isFinite(seconds)) return Math.max(0, seconds) * 1_000;
  if (headers.get('x-ratelimit-remaining') !== '0') return undefined;
  const reset = Number(headers.get('x-ratelimit-reset') ?? NaN);
  return Number.isFinite(reset) ? Math.max(0, reset * 1_000 - Date.now()) : undefined;
}
