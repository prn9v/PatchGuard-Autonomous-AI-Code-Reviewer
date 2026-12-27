export type GeminiErrorKind =
  | 'NOT_CONFIGURED'
  | 'AUTHENTICATION'
  | 'MODEL_NOT_FOUND'
  | 'BAD_REQUEST'
  | 'RATE_LIMITED'
  | 'QUOTA_EXHAUSTED'
  | 'TIMEOUT'
  | 'UNAVAILABLE'
  | 'INVALID_RESPONSE';

const MESSAGES: Record<GeminiErrorKind, string> = {
  NOT_CONFIGURED: 'Gemini is not configured. Set GEMINI_API_KEY and GEMINI_MODEL.',
  AUTHENTICATION: 'Gemini rejected the API key. Check GEMINI_API_KEY and its permissions.',
  MODEL_NOT_FOUND: 'Gemini does not offer the configured model. Check GEMINI_MODEL.',
  BAD_REQUEST: 'Gemini rejected the request.',
  RATE_LIMITED: 'Gemini is limiting requests. Try again in a few minutes.',
  QUOTA_EXHAUSTED: 'The Gemini quota is used up. Try again after it resets or raise the limit.',
  TIMEOUT: 'Gemini did not answer in time.',
  UNAVAILABLE: 'Gemini is not available right now.',
  INVALID_RESPONSE: 'Gemini repeatedly returned an answer in the wrong format.',
};

const RETRYABLE: GeminiErrorKind[] = ['RATE_LIMITED', 'TIMEOUT', 'UNAVAILABLE', 'INVALID_RESPONSE'];

/** A failed Gemini request. The message is safe to show and never contains prompts or credentials. */
export class GeminiError extends Error {
  readonly retryable: boolean;

  constructor(
    readonly kind: GeminiErrorKind,
    /** How long Gemini asked us to wait. */
    readonly retryAfterMs?: number,
  ) {
    super(MESSAGES[kind]);
    this.name = 'GeminiError';
    this.retryable = RETRYABLE.includes(kind);
  }

  static from(error: unknown): GeminiError {
    if (error instanceof GeminiError) return error;
    const status = statusOf(error);
    if (status === 400) {
      return new GeminiError(/API[_ ]key/i.test(messageOf(error)) ? 'AUTHENTICATION' : 'BAD_REQUEST');
    }
    if (status === 401 || status === 403) return new GeminiError('AUTHENTICATION');
    if (status === 404) return new GeminiError('MODEL_NOT_FOUND');
    if (status === 408 || status === 504) return new GeminiError('TIMEOUT');
    if (status === 429) {
      const text = messageOf(error);
      if (/PerDay/i.test(text)) return new GeminiError('QUOTA_EXHAUSTED');
      const seconds = /"retryDelay"\s*:\s*"(\d+(?:\.\d+)?)s"/.exec(text)?.[1];
      return new GeminiError('RATE_LIMITED', seconds ? Number(seconds) * 1_000 : undefined);
    }
    if (status !== undefined && status < 500) return new GeminiError('BAD_REQUEST');
    // Server errors, and connections that broke before a status arrived.
    return new GeminiError('UNAVAILABLE');
  }
}

function statusOf(error: unknown): number | undefined {
  if (typeof error !== 'object' || error === null || !('status' in error)) return undefined;
  return typeof error.status === 'number' ? error.status : undefined;
}

function messageOf(error: unknown): string {
  const details = typeof error === 'object' && error !== null && 'errorDetails' in error ? error.errorDetails : '';
  return `${error instanceof Error ? error.message : ''} ${JSON.stringify(details) ?? ''}`;
}
