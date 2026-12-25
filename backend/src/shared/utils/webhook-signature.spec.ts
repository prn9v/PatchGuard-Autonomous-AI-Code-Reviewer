import { isValidWebhookSignature, signWebhookBody } from './webhook-signature';

describe('webhook signature', () => {
  // The example from GitHub's documentation.
  const secret = "It's a Secret to Everybody";
  const body = Buffer.from('Hello, World!');
  const signature = 'sha256=757107ea0eb2509fc211221cce984b8a37570b6d7586c22c46f4379c8b043e17';

  it("matches GitHub's documented example", () => {
    expect(signWebhookBody(body, secret)).toBe(signature);
    expect(isValidWebhookSignature(body, signature, secret)).toBe(true);
  });

  it.each([
    ['a missing header', undefined],
    ['an empty header', ''],
    ['the older SHA-1 scheme', 'sha1=757107ea0eb2509fc211221cce984b8a37570b6d'],
    ['a truncated digest', signature.slice(0, -2)],
    ['a digest that is not hex', `sha256=${'z'.repeat(64)}`],
    ['another digest', `sha256=${'0'.repeat(64)}`],
  ])('rejects %s', (_name, header) => {
    expect(isValidWebhookSignature(body, header, secret)).toBe(false);
  });

  it('rejects a changed body and a wrong secret', () => {
    expect(isValidWebhookSignature(Buffer.from('Hello, World?'), signature, secret)).toBe(false);
    expect(isValidWebhookSignature(body, signature, 'other')).toBe(false);
  });
});
