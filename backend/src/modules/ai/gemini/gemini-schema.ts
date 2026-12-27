import { z } from 'zod';

/** The keywords of Gemini's responseSchema. Others make the API reject the request. */
const SUPPORTED = new Set([
  'type',
  'description',
  'enum',
  'items',
  'properties',
  'required',
  'nullable',
  'anyOf',
]);

/**
 * Converts a Zod schema to the OpenAPI subset that Gemini accepts. Limits such
 * as maxLength are left out here and enforced when the answer is parsed.
 */
export function toGeminiSchema(schema: z.ZodType): Record<string, unknown> {
  return clean(z.toJSONSchema(schema, { target: 'openapi-3.0', io: 'input' })) as Record<string, unknown>;
}

function clean(node: unknown): unknown {
  if (typeof node !== 'object' || node === null) return node;
  const result: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(node)) {
    if (!SUPPORTED.has(key)) continue;
    if (key === 'properties') {
      result[key] = Object.fromEntries(
        Object.entries(value as Record<string, unknown>).map(([name, child]) => [name, clean(child)]),
      );
    } else if (key === 'items') result[key] = clean(value);
    else if (key === 'anyOf') result[key] = (value as unknown[]).map(clean);
    else result[key] = value;
  }
  return result;
}
