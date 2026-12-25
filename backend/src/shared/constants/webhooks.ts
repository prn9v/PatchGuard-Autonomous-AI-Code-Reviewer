export const WEBHOOK_QUEUE = 'github-webhooks';
export const PROCESS_WEBHOOK_JOB = 'process-webhook';
export const RECOVER_WEBHOOKS_JOB = 'recover-webhooks';

export const WEBHOOK_JOB_ATTEMPTS = 8;
export const WEBHOOK_JOB_BACKOFF_MS = 5_000;

/** GitHub's own ceiling for a webhook payload. */
export const WEBHOOK_BODY_LIMIT = '25mb';
export const WEBHOOK_PATH = '/api/webhooks/github';
