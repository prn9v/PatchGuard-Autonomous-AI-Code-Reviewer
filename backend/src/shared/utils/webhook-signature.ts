import { createHmac, timingSafeEqual } from 'node:crypto';

const SIGNATURE_PATTERN = /^sha256=([0-9a-f]{64})$/i;

export function signWebhookBody(body: Buffer | string, secret: string): string {
  return `sha256=${createHmac('sha256', secret).update(body).digest('hex')}`;
}

/** Checks X-Hub-Signature-256 against the exact bytes GitHub sent, in constant time. */
export function isValidWebhookSignature(
  body: Buffer,
  signature: string | undefined,
  secret: string,
): boolean {
  const match = signature ? SIGNATURE_PATTERN.exec(signature) : null;
  if (!match?.[1]) return false;
  const received = Buffer.from(match[1], 'hex');
  const expected = createHmac('sha256', secret).update(body).digest();
  return timingSafeEqual(received, expected);
}
