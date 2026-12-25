/** A failed GitHub request. The message never includes tokens or response bodies. */
export class GithubApiError extends Error {
  constructor(
    message: string,
    readonly status: number | undefined,
    /** Whether the same request may succeed later. */
    readonly retryable: boolean,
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
    );
  }
}
